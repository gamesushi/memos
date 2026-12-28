package schedule

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

func TestScheduleRecommendations(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	group, viewer := discoverySpace(t, s, "fan-feed")
	now := time.Now().Truncate(time.Second)
	add := func(uid, name, venue string, days int) {
		start := now.Add(time.Duration(days) * 24 * time.Hour).Unix()
		event := &store.ScheduleEvent{UID: uid, Title: uid, Location: venue, Description: "[Fan event: concert]\nartists: " + name + "\n\n", SpaceID: group, CreatorID: viewer, Version: 1, State: "PUBLISHED", Start: start, End: start + 3600, TimeZone: "UTC"}
		require.NoError(t, Validate(event))
		ok, err := s.CreateScheduleEvent(ctx, event, store.SpaceMemberRoleAdmin)
		require.NoError(t, err)
		require.True(t, ok)
	}
	set := func(uid, choice string) {
		ok, err := s.SetFanPlan(ctx, group, viewer, "", uid, choice)
		require.NoError(t, err)
		require.True(t, ok)
	}
	get := func() CatalogPage {
		page, err := Recommend(ctx, s, group, viewer, now)
		require.NoError(t, err)
		return page
	}
	add("old1", "Moon", "Hall", -3)
	add("old2", "Sun", "Hall", -2)
	add("pastplan", "Cloud", "Stage", -1)
	add("upcoming", "Star", "Hall", 1)
	add("same", "Moon", "Other", 3)
	add("planned", "Moon", "Hall", 2)
	set("pastplan", "GOING")
	require.Equal(t, "UPCOMING", get().Events[0].MatchReason)
	set("old1", "ATTENDED")
	set("old2", "ATTENDED")
	set("planned", "TICKETED")
	page := get()
	require.Equal(t, 2, page.Total)
	require.Equal(t, "PERFORMER", page.Events[0].MatchReason)
	require.Equal(t, "VENUE", page.Events[1].MatchReason)
	require.Contains(t, page.Topics, DiscussionTopic{"event/planned", "planned"})
	require.NotContains(t, page.Topics, DiscussionTopic{"event/pastplan", "pastplan"})
	ok, err := s.SetFanPlan(ctx, group, viewer, "水树奈奈", "", "FOLLOW")
	require.NoError(t, err)
	require.True(t, ok)
	start := now.Add(8 * 24 * time.Hour)
	item := Listing{Key: "/events/108", URL: eventernoteSite + "/events/108", Title: "Live", Start: start.Unix(), Day: start.Format(time.DateOnly), Cast: "水樹奈々", Kind: "concert"}
	items := []Listing{item}
	for i, flag := range []string{"postponed", "cancelled", "past", "later"} {
		l := item
		l.Key += string(rune('1' + i))
		l.URL = eventernoteSite + l.Key
		l.NeedsCheck = flag == "postponed"
		l.Cancelled = flag == "cancelled"
		if flag == "past" {
			l.Start = now.Unix() - 10
		}
		if flag == "later" {
			l.Start = now.Add(92 * 24 * time.Hour).Unix()
		}
		items = append(items, l)
	}
	records, err := archiveRows(items, now)
	require.NoError(t, err)
	c, ok, err := s.ClaimCatalogSource(ctx, archiveSource, now.Unix())
	require.NoError(t, err)
	require.True(t, ok)
	require.NoError(t, s.SaveCatalogPage(ctx, c, records))
	page = get()
	require.Equal(t, 3, page.Total)
	require.Equal(t, "FOLLOW", page.Events[0].MatchReason)
	require.Equal(t, "水樹奈々", page.Events[0].MatchName)
	require.Contains(t, page.Topics, DiscussionTopic{CatalogDiscussionTag("artist", "eventernote:28"), "水樹奈々"})
	require.Empty(t, page.Events[0].Item.UID)
	set("old2", "")
	require.Equal(t, "SIMILAR", get().Events[2].MatchReason)

	// Once published in the space, one show has two threads but only one card.
	local := &store.ScheduleEvent{UID: "imported", SpaceID: group, CreatorID: viewer, Version: 1, State: "PUBLISHED", Title: item.Title, Description: item.description(), Start: item.Start, End: item.Start + 3600, TimeZone: "UTC"}
	require.NoError(t, Validate(local))
	ok, err = s.CreateScheduleEvent(ctx, local, store.SpaceMemberRoleAdmin)
	require.NoError(t, err)
	require.True(t, ok)
	page = get()
	require.Equal(t, 3, page.Total)
	require.Equal(t, "imported", page.Events[0].Item.UID)
	require.Contains(t, page.Topics, DiscussionTopic{"event/imported", item.Title})
	require.Contains(t, page.Topics, DiscussionTopic{CatalogDiscussionTag("show", "eventernote:/events/108"), item.Title})
	set("imported", "GOING")
	page = get()
	require.Equal(t, 2, page.Total)
	require.Contains(t, page.Topics, DiscussionTopic{"event/imported", item.Title})
}
