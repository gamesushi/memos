package schedule

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"golang.org/x/net/html"

	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

func TestCatalogSharing(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	admin, err := s.CreateUser(ctx, &store.User{Username: "catalog-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	makeGroup := func(uid string) int32 {
		g, err := s.CreateSpace(ctx, &store.Space{UID: uid, Title: uid}, admin.ID)
		require.NoError(t, err)
		return g.ID
	}
	a, b := makeGroup("fans-one"), makeGroup("fans-two")
	now := time.Date(2030, 4, 1, 0, 0, 0, 0, time.UTC)
	requests := 0
	body := `<h2>Novaのイベント・ライブ情報(直近3ヶ月)</h2><div class="gb_event_list"><ul><li class="clearfix">
	<div class="date">2030-05-01</div><h4><a href="/events/15">Festival</a></h4><a href="/places/14">Hall</a>
	<span class="s">開場 15:00 開演 16:00 終演 18:30</span><a href="/actors/Nova/2">Nova</a><a href="/actors/Luna/3">Luna</a>
	</li></ul></div>`
	read := func(_ context.Context, url string) (*html.Node, error) {
		requests++
		return html.Parse(strings.NewReader(body))
	}
	run := func() {
		t.Helper()
		// Discard the process cache to simulate restarts between groups.
		require.NoError(t, syncDue(ctx, s, map[string]cachedListings{}, read, now))
	}
	search := func(group int32, q CatalogQuery) CatalogPage {
		t.Helper()
		p, err := SearchCatalog(ctx, s, group, q, now)
		require.NoError(t, err)
		return p
	}
	const source = "eventernote:2"
	require.NoError(t, s.ConfigureScheduleFeed(ctx, a, admin.ID, source, true))
	run()
	require.Equal(t, 1, requests)
	inA := search(a, CatalogQuery{}).Events[0]
	require.True(t, inA.Subscribed)
	require.NotEmpty(t, inA.Item.UID)
	inB := search(b, CatalogQuery{Query: "Ｎｏｖａ"}).Events[0]
	require.False(t, inB.Subscribed)
	require.Empty(t, inB.Item.UID)
	require.Equal(t, inA.Key, inB.Key)
	require.Equal(t, "place:14", inB.Venue.Key)
	artists := search(b, CatalogQuery{View: "ARTISTS"})
	require.Equal(t, 2, artists.Total)
	require.Equal(t, 1, search(b, CatalogQuery{View: "VENUES"}).Profiles[0].Count)
	require.Equal(t, 1, search(b, CatalogQuery{ArtistKey: "eventernote:3", VenueKey: "place:14"}).Total)
	require.Zero(t, search(b, CatalogQuery{VenueKey: "place:15"}).Total)
	load := func(group int32) *store.ScheduleEvent {
		rows, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{SpaceID: group, ViewerID: admin.ID, Start: now.Unix(), End: now.Add(50 * 24 * time.Hour).Unix()})
		require.NoError(t, err)
		require.Len(t, rows, 1)
		return rows[0]
	}
	local := load(a)
	local.Description += "\nSecret meeting point"
	ok, err := s.UpdateScheduleEvent(ctx, local, admin.ID)
	require.NoError(t, err)
	require.True(t, ok)
	now = now.Add(time.Hour)
	require.NoError(t, s.ConfigureScheduleFeed(ctx, b, admin.ID, source, true))
	run()
	require.Equal(t, 1, requests)
	require.NotEqual(t, local.UID, load(b).UID)
	require.NotContains(t, load(b).Description, "Secret")
	require.Zero(t, search(b, CatalogQuery{Query: "Secret"}).Total)
	now = now.Add(5 * time.Hour)
	body = strings.ReplaceAll(body, "16:00", "17:00")
	run()
	require.Equal(t, 2, requests)
	require.Equal(t, local.Start+3600, load(a).Start)
	require.Equal(t, load(a).Start, load(b).Start)
	require.Contains(t, load(a).Description, "Secret")
	require.NotContains(t, load(b).Description, "Secret")
	require.NoError(t, s.ConfigureScheduleFeed(ctx, b, admin.ID, source, false))
	now = now.Add(6 * time.Hour)
	body = strings.ReplaceAll(body, "17:00", "17:30")
	run()
	require.Equal(t, load(b).Start+1800, load(a).Start)
	now = now.Add(6 * time.Hour)
	body = "maintenance"
	run()
	require.True(t, search(b, CatalogQuery{}).Events[0].Stale)
	require.NoError(t, s.ConfigureScheduleFeed(ctx, a, admin.ID, source, false))
	now = now.Add(8 * 24 * time.Hour)
	require.NoError(t, s.PruneCatalogSources(ctx, now.Add(-catalogRetention).Unix()))
	require.Zero(t, search(b, CatalogQuery{}).Total)
	require.Equal(t, local.UID, load(a).UID)
}

func TestCatalogLeaseAndPaging(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	now := time.Now().Truncate(time.Second)
	first, ok, err := s.ClaimCatalogSource(ctx, "eventernote:2", now.Unix())
	require.NoError(t, err)
	require.True(t, ok)
	_, ok, err = s.ClaimCatalogSource(ctx, first.Source, now.Unix())
	require.NoError(t, err)
	require.False(t, ok)
	now = now.Add(3 * time.Minute)
	next, ok, err := s.ClaimCatalogSource(ctx, first.Source, now.Unix())
	require.NoError(t, err)
	require.True(t, ok)
	require.Error(t, s.SaveCatalogSource(ctx, first))
	var shows []Listing
	for i := 0; i < 26; i++ {
		shows = append(shows, Listing{Key: "/events/" + strconv.Itoa(i+1), Title: "Show", Day: now.Add(24 * time.Hour).Format(time.DateOnly), Cast: "Nova", Kind: "concert", Venue: "Hall"})
	}
	raw, err := json.Marshal(shows)
	require.NoError(t, err)
	next.Status = "OK"
	next.Snapshot = string(raw)
	next.Checked = now.Unix()
	next.Synced = now.Unix()
	next.Next = now.Add(6 * time.Hour).Unix()
	require.NoError(t, s.SaveCatalogSource(ctx, next))
	other, ok, err := s.ClaimCatalogSource(ctx, "eventernote:3", now.Unix())
	require.NoError(t, err)
	require.True(t, ok)
	next.Source = other.Source
	next.Revision = other.Revision
	require.NoError(t, s.SaveCatalogSource(ctx, next))
	p, err := SearchCatalog(ctx, s, 1, CatalogQuery{}, now)
	require.NoError(t, err)
	require.Equal(t, 26, p.Total)
	require.Len(t, p.Events, 24)
	last, err := SearchCatalog(ctx, s, 1, CatalogQuery{Offset: p.Next}, now)
	require.NoError(t, err)
	require.Len(t, last.Events, 2)
	require.Zero(t, last.Next)
}
