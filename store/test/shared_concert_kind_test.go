package test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

// Plain schedule items must not appear as shared concerts on fan cards.
func TestSharedConcertsIgnorePlainSchedule(t *testing.T) {
	ctx := t.Context()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()
	a, err := ts.CreateUser(ctx, &store.User{Username: "kind-a", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	b, err := ts.CreateUser(ctx, &store.User{Username: "kind-b", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	g, err := ts.CreateSpace(ctx, &store.Space{UID: "kind-space", Title: "Kind"}, a.ID)
	require.NoError(t, err)
	_, err = createSpaceMemberForTest(ctx, ts, &store.SpaceMember{SpaceID: g.ID, UserID: b.ID, Role: store.SpaceMemberRoleUser}, a.ID)
	require.NoError(t, err)
	for _, id := range []int32{a.ID, b.ID} {
		ok, err := ts.SetFanPlan(ctx, g.ID, id, "X", "", "FOLLOW")
		require.NoError(t, err)
		require.True(t, ok)
	}
	require.NoError(t, ts.SetFanCard(ctx, g.ID, a.ID, "", []string{"X"}, true))
	now := time.Now().Unix()
	for i, e := range []struct{ uid, desc string }{
		{"concert", "[Fan event: concert]\nlive"},
		{"convention", "[Fan event: convention]\nexpo"},
		{"dentist", ""},
		{"lunch", "lunch"},
	} {
		start := now - int64(i+1)*86400
		ok, err := ts.CreateScheduleEvent(ctx, &store.ScheduleEvent{UID: e.uid, SpaceID: g.ID, CreatorID: a.ID, Title: e.uid, Description: e.desc, Start: start, End: start + 60, LastEnd: start + 60, TimeZone: "Asia/Tokyo", WeeklyCount: 1, State: "PUBLISHED", Version: 1}, store.SpaceMemberRoleAdmin)
		require.NoError(t, err)
		require.True(t, ok)
		for _, id := range []int32{a.ID, b.ID} {
			ok, err := ts.SetFanPlan(ctx, g.ID, id, "", e.uid, "ATTENDED")
			require.NoError(t, err)
			require.True(t, ok)
		}
	}
	ok, err := ts.SetFanProfileSharing(ctx, g.ID, a.ID, "DETAILS")
	require.NoError(t, err)
	require.True(t, ok)
	cards, _, err := ts.ListFanCards(ctx, g.ID, b.ID)
	require.NoError(t, err)
	require.Len(t, cards, 1)
	require.EqualValues(t, 2, cards[0].ConcertCount)
	titles := []string{}
	for _, c := range cards[0].Concerts {
		titles = append(titles, c.Title)
	}
	require.ElementsMatch(t, []string{"concert", "convention"}, titles)
}
