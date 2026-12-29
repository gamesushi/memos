package test

import (
	"database/sql"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

func TestFanFollowing(t *testing.T) {
	ctx := t.Context()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()
	owner, err := ts.CreateUser(ctx, &store.User{Username: "fan-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	viewer, err := ts.CreateUser(ctx, &store.User{Username: "fan-viewer", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	g, err := ts.CreateSpace(ctx, &store.Space{UID: "fan-friends", Title: "Friends"}, owner.ID)
	require.NoError(t, err)
	_, err = createSpaceMemberForTest(ctx, ts, &store.SpaceMember{SpaceID: g.ID, UserID: viewer.ID, Role: store.SpaceMemberRoleUser}, owner.ID)
	require.NoError(t, err)
	plan := func(id int32, artist, uid, choice string) {
		t.Helper()
		ok, err := ts.SetFanPlan(ctx, g.ID, id, artist, uid, choice)
		require.NoError(t, err)
		require.True(t, ok)
	}
	plan(owner.ID, "A", "", "FOLLOW")
	save := func(enabled bool) {
		t.Helper()
		require.NoError(t, ts.SetFanCard(ctx, g.ID, owner.ID, "", []string{"A"}, enabled))
	}
	get := func() store.FanCard {
		t.Helper()
		cards, _, err := ts.ListFanCards(ctx, g.ID, viewer.ID)
		require.NoError(t, err)
		require.Len(t, cards, 1)
		return cards[0]
	}
	set := func(follow bool) error { return ts.SetFanFollowing(ctx, g.ID, viewer.ID, owner.Username, follow) }
	save(false)
	require.ErrorIs(t, set(true), sql.ErrNoRows)
	save(true)
	require.ErrorIs(t, ts.SetFanFollowing(ctx, g.ID, owner.ID, owner.Username, true), sql.ErrNoRows)
	require.NoError(t, set(true))
	require.NoError(t, set(true))
	save(true)
	require.True(t, get().Following)
	require.NoError(t, set(false))
	require.False(t, get().Following)
	require.NoError(t, set(true))
	save(false)
	save(true)
	require.False(t, get().Following)
	now := time.Now().Unix()
	for i := 1; i <= 5; i++ {
		uid := "concert" + strconv.Itoa(i)
		tsStart := now - int64(i)*86400
		event := &store.ScheduleEvent{UID: uid, SpaceID: g.ID, CreatorID: owner.ID, Title: uid, Description: "[Fan event: concert]\nlive", Start: tsStart, End: tsStart + 60, LastEnd: tsStart + 60, TimeZone: "Asia/Tokyo", WeeklyCount: 1, State: "PUBLISHED", Version: 1}
		ok, err := ts.CreateScheduleEvent(ctx, event, store.SpaceMemberRoleAdmin)
		require.NoError(t, err)
		require.True(t, ok)
		plan(owner.ID, "", uid, "ATTENDED")
		if i != 1 {
			plan(viewer.ID, "", uid, "ATTENDED")
		}
	}
	for _, visibility := range []string{"PRIVATE", "SUMMARY", "DETAILS", "PRIVATE"} {
		ok, err := ts.SetFanProfileSharing(ctx, g.ID, owner.ID, visibility)
		require.NoError(t, err)
		require.True(t, ok)
		c := get()
		if visibility == "DETAILS" {
			require.EqualValues(t, 4, c.ConcertCount)
			require.Len(t, c.Concerts, 3)
			require.Equal(t, "concert2", c.Concerts[0].Title)
		} else {
			require.Zero(t, c.ConcertCount)
			require.Empty(t, c.Concerts)
		}
	}
	require.NoError(t, set(true))
	plan(owner.ID, "A", "", "")
	plan(owner.ID, "A", "", "FOLLOW")
	save(true)
	require.False(t, get().Following)
}
