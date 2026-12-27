package schedule

import (
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

type pushClient func(*http.Request) (*http.Response, error)

func (f pushClient) Do(r *http.Request) (*http.Response, error) { return f(r) }

func TestWebPushDelivery(t *testing.T) {
	priv, pub, err := webpush.GenerateVAPIDKeys()
	require.NoError(t, err)
	t.Setenv("MEMOS_PUSH_PRIVATE_KEY", priv)
	t.Setenv("MEMOS_PUSH_PUBLIC_KEY", pub)
	t.Setenv("MEMOS_PUSH_CONTACT", "ops@example.com")
	cfg := LoadPushConfig()
	require.Equal(t, pub, cfg.PublicKey)
	_, deviceKey, err := webpush.GenerateVAPIDKeys()
	require.NoError(t, err)
	d := &store.ScheduleDelivery{ScheduleDevice: store.ScheduleDevice{Endpoint: "https://fcm.googleapis.com/fcm/send/test", Auth: base64.RawURLEncoding.EncodeToString(make([]byte, 16)), P256dh: deviceKey}, ID: 52, Attempts: 1}
	require.True(t, ValidDevice(d.ScheduleDevice))
	for _, response := range []int{201, 410, 429, 503} {
		called := false
		client := pushClient(func(r *http.Request) (*http.Response, error) {
			called = true
			require.Equal(t, d.Endpoint, r.URL.String())
			require.Equal(t, "schedule-52", r.Header.Get("Topic"))
			require.Equal(t, "aes128gcm", r.Header.Get("Content-Encoding"))
			require.NotEmpty(t, r.Header.Get("Authorization"))
			return &http.Response{StatusCode: response, Body: io.NopCloser(strings.NewReader(""))}, nil
		})
		retry, expired := sendPush(context.Background(), cfg, client, d)
		require.True(t, called)
		require.Equal(t, response == 410, expired)
		require.Equal(t, response == 429 || response == 503, retry > time.Now().Unix())
	}
	d.Endpoint = "https://example.org/test"
	require.False(t, ValidDevice(d.ScheduleDevice))
}
