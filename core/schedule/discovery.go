package schedule

import (
	"context"
	"encoding/json"
	"log/slog"
	"os"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/pkg/errors"
	"golang.org/x/net/html"

	"github.com/usememos/memos/store"
)

// These keys are internal catalog jobs, never group publishing sources.
const (
	discoveryLatest = "eventernote:latest"
	discoveryWeek   = "eventernote:week"
)

func isDiscovery(source string) bool { return source == discoveryLatest || source == discoveryWeek }

// DiscoveryInfo exposes job health without exposing any group settings.
type DiscoveryInfo struct {
	Source, Status string
	Synced, Next   int64
}

func discoveryEnabled() bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("MEMOS_EVENTERNOTE_DISCOVERY"))) {
	case "0", "off", "false":
		return false
	default:
		return true
	}
}

func discoveryInfo() []DiscoveryInfo {
	status := "QUEUED"
	if !discoveryEnabled() {
		status = "OFF"
	}
	return []DiscoveryInfo{{Source: discoveryLatest, Status: status}, {Source: discoveryWeek, Status: status}}
}

func syncDiscovery(ctx context.Context, s *store.Store, cache map[string]cachedListings, read pageReader, now time.Time) error {
	if !discoveryEnabled() || (cache[discoveryLatest].expires.After(now) && cache[discoveryWeek].expires.After(now)) {
		return nil
	}
	present, err := s.HasCatalogAudience(ctx)
	if err != nil || !present {
		return err
	}
	for _, source := range []string{discoveryLatest, discoveryWeek} {
		result, err := publicListings(ctx, s, cache, read, source, now)
		if err != nil {
			return err
		}
		if result.err != nil {
			slog.Warn("Eventernote discovery unavailable", "source", source, "retry", result.expires)
		}
	}
	return nil
}

func earliestDiscovery(a, b int64) int64 {
	if a == 0 || b == 0 {
		return max(a, b)
	}
	return min(a, b)
}

func loadDiscovery(ctx context.Context, source string, read pageReader, now time.Time, snapshot string) ([]Listing, error) {
	japan := now.In(time.FixedZone("JST", 9*3600))
	address := eventernoteSite + "/events/?type=2"
	day := ""
	limit := 1200
	if source == discoveryWeek {
		// A single date per run. A 24-hour cycle visits each of the next seven dates.
		day = japan.AddDate(0, 0, 1+japan.Hour()%7).Format(time.DateOnly)
		address = eventernoteSite + "/events/month/" + day
		limit = 300
	}
	doc, err := read(ctx, address)
	if err != nil {
		return nil, err
	}
	var list *html.Node
	header := false
	for n := range doc.Descendants() {
		if n.Data == "h2" {
			title := pageText(n)
			header = (day == "" && strings.HasPrefix(title, "新着イベント一覧")) || (day != "" && strings.Contains(title, "月のイベント・ライブ情報"))
		}
		if header && n.Data == "div" && hasClass(n, "gb_event_list") {
			list = n
			break
		}
	}
	if list == nil {
		return nil, errors.New("unrecognized discovery list")
	}
	incoming, err := parseEventernoteRows(list, "", "")
	if err != nil {
		return nil, err
	}
	var prior []Listing
	if err = json.Unmarshal([]byte(snapshot), &prior); err != nil {
		return nil, err
	}
	known := map[string]int64{}
	for _, item := range prior {
		known[item.Key] = item.Discovered
	}
	seen := map[string]bool{}
	items := make([]Listing, 0, len(incoming)+len(prior))
	today := japan.Format(time.DateOnly)
	bytesLeft := 6 << 20
	keep := func(l Listing) {
		if seen[l.Key] {
			return
		}
		seen[l.Key] = true
		if len(items) >= limit || l.Observed < now.Add(-catalogRetention).Unix() || (l.End > 0 && l.End <= now.Unix()) || (l.End == 0 && l.Day < today) {
			return
		}
		// Keep the combined snapshot safely below MySQL MEDIUMTEXT.
		raw, err := json.Marshal(l)
		if err != nil || len(raw) > bytesLeft {
			return
		}
		bytesLeft -= len(raw) + 1
		items = append(items, l)
	}
	valid := 0
	for _, l := range incoming {
		if _, err := time.Parse(time.DateOnly, l.Day); err != nil || (day != "" && l.Day != day) || strings.IndexFunc(l.Title, unicode.IsControl) >= 0 || utf8.RuneCountInString(l.Title) > 200 || utf8.RuneCountInString(l.Venue) > 300 || utf8.RuneCountInString(l.Cast) > 7000 {
			continue
		}
		valid++
		l.Observed = now.Unix()
		l.Discovered = earliestDiscovery(known[l.Key], l.Observed)
		keep(l)
	}
	if valid == 0 {
		return nil, errors.New("empty discovery list")
	}
	// Leaving the first page is not a cancellation. Keep the event's own age.
	for _, l := range prior {
		keep(l)
	}
	return items, nil
}
