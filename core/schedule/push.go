package schedule

import (
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"github.com/usememos/memos/store"
)

// PushConfig holds deployment-specific VAPID settings, independent of login tokens.
type PushConfig struct {
	PublicKey, PrivateKey, Contact string
}

// LoadPushConfig returns an empty configuration when push has not been configured.
func LoadPushConfig() PushConfig {
	cfg := PushConfig{os.Getenv("MEMOS_PUSH_PUBLIC_KEY"), os.Getenv("MEMOS_PUSH_PRIVATE_KEY"), os.Getenv("MEMOS_PUSH_CONTACT")}
	raw, err := base64.RawURLEncoding.DecodeString(cfg.PrivateKey)
	if err != nil || cfg.Contact == "" {
		return PushConfig{}
	}
	key, err := ecdh.P256().NewPrivateKey(raw)
	if err != nil || base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes()) != cfg.PublicKey {
		return PushConfig{}
	}
	return cfg
}

// ValidDevice limits outbound requests to known browser-operated push services.
func ValidDevice(d store.ScheduleDevice) bool {
	u, err := url.Parse(d.Endpoint)
	if err != nil || len(d.Endpoint) > 4096 || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.Fragment != "" || len(u.Path) < 2 {
		return false
	}
	switch u.Host {
	case "fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com":
	default:
		if !strings.HasSuffix(u.Host, ".notify.windows.com") {
			return false
		}
	}
	auth, err := base64.RawURLEncoding.DecodeString(d.Auth)
	if err != nil || len(auth) != 16 {
		return false
	}
	pub, err := base64.RawURLEncoding.DecodeString(d.P256dh)
	if err != nil {
		return false
	}
	_, err = ecdh.P256().NewPublicKey(pub)
	return err == nil
}

// RunPush sends generic inbox prompts only. Details require a signed-in inbox read.
func RunPush(ctx context.Context, st *store.Store, cfg PushConfig) {
	if cfg.PublicKey == "" {
		return
	}
	client := &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		count, err := deliverBatch(ctx, st, cfg, client)
		if err != nil && ctx.Err() == nil {
			slog.Warn("schedule push batch failed")
		}
		if err == nil && count == 100 {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func deliverBatch(ctx context.Context, st *store.Store, cfg PushConfig, client webpush.HTTPClient) (int, error) {
	ids, err := st.DueSchedulePushes(ctx, time.Now().Unix())
	if err != nil {
		return 0, err
	}
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for _, id := range ids {
		if ctx.Err() != nil {
			break
		}
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			d, err := st.ClaimSchedulePush(ctx, id, time.Now().Unix())
			if err != nil {
				slog.Warn("schedule reminder claim failed")
				return
			}
			if d == nil {
				return
			}
			retryAt, expired := sendPush(ctx, cfg, client, d)
			if err := st.FinishSchedulePush(ctx, d, retryAt, expired); err != nil && ctx.Err() == nil {
				slog.Warn("schedule reminder acknowledgement failed")
			}
		})
	}
	wg.Wait()
	return len(ids), nil
}

func sendPush(ctx context.Context, cfg PushConfig, client webpush.HTTPClient, d *store.ScheduleDelivery) (int64, bool) {
	if !ValidDevice(d.ScheduleDevice) {
		return 0, true
	}
	tag := "schedule-" + strconv.FormatInt(d.ID, 10)
	sub := &webpush.Subscription{Endpoint: d.Endpoint, Keys: webpush.Keys{Auth: d.Auth, P256dh: d.P256dh}}
	resp, err := webpush.SendNotificationWithContext(ctx, []byte(tag), sub, &webpush.Options{Subscriber: cfg.Contact, VAPIDPublicKey: cfg.PublicKey, VAPIDPrivateKey: cfg.PrivateKey, HTTPClient: client, TTL: 300, Topic: tag})
	if resp != nil {
		defer resp.Body.Close()
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
			return 0, true
		}
		if err == nil && resp.StatusCode < 500 && resp.StatusCode != http.StatusTooManyRequests && resp.StatusCode != http.StatusRequestTimeout {
			return 0, false
		}
	}
	if d.Attempts >= 4 {
		return 0, false
	}
	return time.Now().Add(time.Minute << uint(d.Attempts-1)).Unix(), false
}
