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

func TestEventernoteSharedBill(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	admin, err := s.CreateUser(ctx, &store.User{Username: "concert-admin", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	group, err := s.CreateSpace(ctx, &store.Space{UID: "concert-crew", Title: "Concert"}, admin.ID)
	require.NoError(t, err)
	now := time.Now().UTC().Truncate(time.Second)
	start := now.Add(72 * time.Hour)
	l := Listing{Key: "/events/10", Title: "Festival", Kind: "concert", Cast: "A、B", URL: eventernoteSite + "/events/10", Day: start.Format(time.DateOnly), Start: start.Unix(), End: start.Add(time.Hour).Unix()}
	run := func(source string, item Listing) {
		t.Helper()
		require.NoError(t, s.ConfigureScheduleFeed(ctx, group.ID, admin.ID, source, true))
		feeds, err := s.ScheduleFeeds(ctx, group.ID, 0)
		require.NoError(t, err)
		for _, f := range feeds {
			if f.Source == source {
				require.NoError(t, reconcile(ctx, s, f, []Listing{item}, now))
				return
			}
		}
		t.Fatal("source missing")
	}
	current := func() *store.ScheduleEvent {
		events, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{SpaceID: group.ID, ViewerID: admin.ID, Start: now.Unix(), End: now.Add(100 * time.Hour).Unix()})
		require.NoError(t, err)
		require.Len(t, events, 1)
		return events[0]
	}
	run("eventernote:1", l)
	uid := current().UID
	l.Start += 3600
	l.End += 3600
	run("eventernote:2", l)
	require.Equal(t, start.Unix(), current().Start)
	run("eventernote:1", l)
	require.Equal(t, uid, current().UID)
	require.Equal(t, l.Start, current().Start)
	l.Start, l.End = 0, 0
	l.NeedsCheck = true
	run("eventernote:1", l)
	require.Equal(t, uid, current().UID)
}

func TestEventernoteLive(t *testing.T) {
	if os.Getenv("MEMOS_TEST_EVENTERNOTE") != "1" {
		t.Skip("external source check")
	}
	items, err := loadOfficial(t.Context(), "eventernote:28", readPage)
	require.NoError(t, err)
	require.NotEmpty(t, items)
	for _, l := range items {
		t.Log(l.Artist, l.Key, l.Day, l.Doors, l.Start, l.End, l.Venue)
	}
}

func TestEventernoteArtist(t *testing.T) {
	for _, bad := range []string{"eventernote:", "eventernote:0", "eventernote:008", "eventernote:13?foo", "eventernote:../../users", "eventernote:12345678901", "eventernote:https://example.com/"} {
		require.Empty(t, EventernoteID(bad))
	}
	raw := `<h2>Novaのイベント・ライブ情報(直近3ヶ月)</h2>
	<div class="gb_event_list clearfix"><ul><li class="clearfix ">
	<div class="date"><p>2030-05-01 (<span>日</span>)</p></div>
	<div class="event"><h4><a href="/events/123">Live</a></h4><div class="place"><a href="/places/33">Hall A</a></div>
	<div class="place"><span class="s">開場 15:00 開演 16:00 終演 18:30</p></div>
	<div class="actor"><ul><li><a href="/actors/a/2">Nova</a></li><li><a href="/actors/b/3">Luna</a></li></ul></div>
	</div><div class="note_count">212</div></li></ul></div><a href="/users/aaa">fan</a>`
	read := func(_ context.Context, url string) (*html.Node, error) {
		require.Equal(t, "https://www.eventernote.com/actors/2", url)
		return html.Parse(strings.NewReader(raw))
	}
	get := func() Listing {
		t.Helper()
		items, err := loadOfficial(t.Context(), "eventernote:2", read)
		require.NoError(t, err)
		require.Len(t, items, 1)
		return items[0]
	}
	l := get()
	require.Equal(t, "Nova", l.Artist)
	require.Equal(t, "Nova、Luna", l.Cast)
	require.Equal(t, "Hall A", l.Venue)
	require.Equal(t, "15:00 JST", l.Doors)
	require.Equal(t, "https://www.eventernote.com/events/123", l.URL)
	require.Equal(t, jst(l.Day, "16:00"), l.Start)
	require.Equal(t, jst(l.Day, "18:30"), l.End)
	raw = strings.Replace(raw, "18:30", "-", 1)
	partial := get()
	require.Zero(t, partial.Start)
	require.Equal(t, l.Start, partial.PartialStart)
	raw = strings.Replace(raw, "Live", "【公演中止】Live", 1)
	require.True(t, get().NeedsCheck)
	raw = strings.Replace(raw, "/events/123", "https://example.org/events/123", 1)
	_, err := loadOfficial(t.Context(), "eventernote:2", read)
	require.Error(t, err)
}
