package test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

func TestFanActivity(t *testing.T) {
	ctx := t.Context()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()
	host, err := ts.CreateUser(ctx, &store.User{Username: "photo-host", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	fan, err := ts.CreateUser(ctx, &store.User{Username: "photo-member", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	group, err := ts.CreateSpace(ctx, &store.Space{UID: "fan-album", Title: "Fan album"}, host.ID)
	require.NoError(t, err)
	_, err = createSpaceMemberForTest(ctx, ts, &store.SpaceMember{SpaceID: group.ID, UserID: fan.ID, Role: store.SpaceMemberRoleUser}, host.ID)
	require.NoError(t, err)
	photo, err := ts.CreateMemo(ctx, &store.Memo{UID: "album-photo", CreatorID: host.ID, Content: "#event/live\n\n`Tokyo`\n\n#推し友/思い出写真\n\nsecret", Visibility: store.SpaceAudience, SpaceID: &group.ID})
	require.NoError(t, err)
	list := func(viewer int32, now int64) []store.FanActivitySource {
		t.Helper()
		items, _, err := ts.FanActivitySources(ctx, viewer, now-30*86400, now)
		require.NoError(t, err)
		return items
	}
	now := time.Now().Unix() + 1
	require.Empty(t, list(fan.ID, now))
	_, err = ts.CreateAttachment(ctx, &store.Attachment{UID: "album-cover", CreatorID: host.ID, Filename: "photo.png", Type: "image/png", MemoID: &photo.ID})
	require.NoError(t, err)
	require.Empty(t, list(host.ID, now))
	require.Empty(t, list(fan.ID, now+31*86400))
	first := list(fan.ID, now)
	require.Len(t, first, 1)
	require.Equal(t, photo.UID, first[0].MemoUID)
	receipt := store.FanActivityReceipt{ID: "fan-PHOTO-1", SpaceID: group.ID, Expires: now + 86400}
	require.NoError(t, ts.ReadInboxNotices(ctx, fan.ID, nil, []store.FanActivityReceipt{receipt, receipt}, now))
	_, seen, err := ts.FanActivitySources(ctx, fan.ID, now-86400, now)
	require.NoError(t, err)
	require.True(t, seen[receipt.ID])
	meetup := store.FanMeetup{UID: "activity-test", SpaceID: group.ID, HostID: host.ID, Meeting: now + 3600, Place: "not in inbox"}
	ok, err := ts.ReserveFanMeetup(ctx, meetup)
	require.NoError(t, err)
	require.True(t, ok)
	_, err = ts.CreateMemo(ctx, &store.Memo{UID: meetup.UID, CreatorID: host.ID, Content: "Group invitation", Visibility: store.SpaceAudience, SpaceID: &group.ID})
	require.NoError(t, err)
	require.NoError(t, ts.WithFanMeetup(ctx, group.ID, fan.ID, meetup.UID, func(_ *store.FanMeetup) (*store.FanMeetupChange, error) {
		return &store.FanMeetupChange{UserID: fan.ID, Decision: "PENDING"}, nil
	}))
	requests := list(host.ID, now)
	require.Len(t, requests, 1)
	require.Equal(t, fan.Username, requests[0].Applicant)
	require.Equal(t, "PENDING", requests[0].Decision)
	require.NotZero(t, requests[0].ChangedNS)
	require.Empty(t, list(host.ID, meetup.Meeting))
	require.Len(t, list(fan.ID, now), 1)
}
