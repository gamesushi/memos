package schedule

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"golang.org/x/net/html"

	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

func discoverySpace(t *testing.T, s *store.Store, name string) (int32, int32) {
	t.Helper()
	ctx := t.Context()
	admin, err := s.CreateUser(ctx, &store.User{Username: name, Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	group, err := s.CreateSpace(ctx, &store.Space{UID: name, Title: name}, admin.ID)
	require.NoError(t, err)
	return group.ID, admin.ID
}

func TestDiscoveryWithoutSubscriptions(t *testing.T) {
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "on")
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	now := time.Date(2030, 4, 1, 0, 0, 0, 0, time.UTC)
	start := now
	raw := `<h2>新着イベント一覧(100件)</h2><div class="gb_event_list"><ul>
<li class="clearfix"><div class="date">2030-05-01 (水)</div><h4><a href="/events/1">Concert</a></h4>
<a href="/places/15">Dome</a><span class="s">開場 - 開演 16:00 終演 19:00</span>
<a href="/actors/Nova/10">Nova, Moon</a><a href="/actors/Luna/11">Luna</a><a href="/actors/Luna/11">Luna</a><a href="/users/abc">User</a></li>
<li class="clearfix"><h4><a href="https://example.org/">bad</a></h4></li></ul></div>`
	calls := 0
	read := func(_ context.Context, url string) (*html.Node, error) {
		require.Equal(t, eventernoteSite+"/events/?type=2", url)
		calls++
		return html.Parse(strings.NewReader(raw))
	}
	run := func() {
		t.Helper()
		cache := map[string]cachedListings{discoveryWeek: {expires: now.Add(time.Hour)}}
		require.NoError(t, syncDiscovery(ctx, s, cache, read, now))
	}
	run()
	require.Zero(t, calls)
	one, admin := discoverySpace(t, s, "catalog-one")
	two, _ := discoverySpace(t, s, "catalog-two")
	run()
	run()
	require.Equal(t, 1, calls)
	list := func(group int32, view string) CatalogPage {
		t.Helper()
		p, err := SearchCatalog(ctx, s, group, CatalogQuery{View: view}, now)
		require.NoError(t, err)
		return p
	}
	for _, group := range []int32{one, two} {
		events := list(group, "LATEST")
		require.Equal(t, 1, events.Total)
		require.Equal(t, "eventernote:/events/1", events.Events[0].Key)
		require.Empty(t, events.Events[0].Item.UID)
		require.Equal(t, 2, list(group, "ARTISTS").Total)
		require.Equal(t, "Nova, Moon", events.Events[0].Artists[0].Name)
		require.Equal(t, "place:15", list(group, "VENUES").Profiles[0].Key)
		feeds, err := s.ScheduleFeeds(ctx, group, 0)
		require.NoError(t, err)
		require.Empty(t, feeds)
	}
	own, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{SpaceID: one, ViewerID: admin, Start: now.Unix(), End: now.Add(60 * 24 * time.Hour).Unix()})
	require.NoError(t, err)
	require.Empty(t, own)
	now = now.Add(time.Hour)
	raw = strings.Replace(raw, "16:00", "17:00", 1)
	run()
	p := list(two, "LATEST")
	require.Equal(t, 1, p.Total)
	require.Equal(t, jst("2030-05-01", "17:00"), p.Events[0].Item.Start)
	require.Equal(t, start.Unix(), p.Events[0].Item.Discovered)
	now = now.Add(time.Hour)
	raw = strings.Replace(raw, "/events/1", "/events/2", 1)
	run()
	p = list(one, "LATEST")
	require.Equal(t, 2, p.Total)
	require.Equal(t, "/events/2", p.Events[0].Item.Key)
	require.Equal(t, start.Add(time.Hour).Unix(), p.Events[1].Synced)
	now = now.Add(time.Hour)
	raw = "maintenance"
	run()
	p = list(one, "LATEST")
	require.True(t, p.Events[0].Stale)
	require.Equal(t, "ERROR", p.Discovery[0].Status)
	now = now.Add(catalogRetention)
	require.Zero(t, list(one, "EVENTS").Total)
}

func TestDiscoveryWeek(t *testing.T) {
	now := time.Date(2030, 4, 1, 15, 30, 0, 0, time.UTC)
	raw := `<h2>2030年4月のイベント・ライブ情報</h2><div class="gb_event_list"><ul>
<li class="clearfix"><div class="date">2030-04-03</div><h4><a href="/events/77">コミックマーケット</a></h4>
<a href="/places/22">Hall A</a></li></ul></div>`
	items, err := loadDiscovery(t.Context(), discoveryWeek, func(_ context.Context, url string) (*html.Node, error) {
		require.Equal(t, eventernoteSite+"/events/month/2030-04-03", url)
		return html.Parse(strings.NewReader(raw))
	}, now, "[]")
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.Equal(t, "convention", items[0].Kind)
	require.Empty(t, items[0].Cast)
	require.Zero(t, items[0].Start)
}

func TestDiscoveryBackoff(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	group, _ := discoverySpace(t, s, "catalog-backoff")
	now := time.Now()
	calls := 0
	read := func(context.Context, string) (*html.Node, error) { calls++; return nil, sourceDenied{} }
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "off")
	require.NoError(t, syncDiscovery(ctx, s, map[string]cachedListings{}, read, now))
	require.Zero(t, calls)
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "on")
	require.NoError(t, syncDiscovery(ctx, s, map[string]cachedListings{}, read, now))
	require.NoError(t, syncDiscovery(ctx, s, map[string]cachedListings{}, read, now.Add(time.Hour)))
	require.Equal(t, 1, calls)
	p, err := SearchCatalog(ctx, s, group, CatalogQuery{}, now)
	require.NoError(t, err)
	for _, d := range p.Discovery {
		require.Equal(t, "BLOCKED", d.Status)
		require.Equal(t, now.Add(24*time.Hour).Unix(), d.Next)
	}
}

func TestDiscoveryLive(t *testing.T) {
	if os.Getenv("MEMOS_TEST_DISCOVERY") != "1" {
		t.Skip("external source check")
	}
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "on")
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	group, _ := discoverySpace(t, s, "catalog-live")
	now := time.Now()
	require.NoError(t, syncDiscovery(ctx, s, map[string]cachedListings{}, readPage, now))
	for _, view := range []string{"LATEST", "ARTISTS", "VENUES"} {
		p, err := SearchCatalog(ctx, s, group, CatalogQuery{View: view}, now)
		require.NoError(t, err)
		t.Logf("%s: %d, sources: %+v", view, p.Total, p.Discovery)
		require.Positive(t, p.Total)
	}
}
