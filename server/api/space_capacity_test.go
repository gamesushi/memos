package api

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

// TestSpaceThousandMembers exercises a full invitation-only roster, not concurrent traffic.
func TestSpaceThousandMembers(t *testing.T) {
	if testing.Short() {
		t.Skip("creates 999 accepted invitations")
	}
	ctx := context.Background()
	service := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, service, "schedule-owner", store.RoleUser)
	ownerCtx := userCtx(ctx, owner.ID)
	space, err := service.CreateSpace(ownerCtx, &apipb.CreateSpaceRequest{
		Space: &apipb.Space{Title: "Campus calendar"},
	})
	require.NoError(t, err)

	ids := []int32{owner.ID}
	want := map[string]bool{BuildUserName(owner.Username): true}
	for i := 1; i < 1000; i++ {
		user := createSpaceTestUser(ctx, t, service, fmt.Sprintf("student-%04d", i), store.RoleUser)
		inviteAndAcceptSpaceTestUser(ctx, t, service, owner, user, space, apipb.SpaceMember_USER)
		ids = append(ids, user.ID)
		want[BuildUserName(user.Username)] = true
	}
	pending := createSpaceTestUser(ctx, t, service, "pending-student", store.RoleUser)
	inviteSpaceTestUser(ctx, t, service, owner, pending, space, apipb.SpaceMember_USER)
	_, err = service.ListSpaceMembers(userCtx(ctx, pending.ID), &apipb.ListSpaceMembersRequest{Parent: space.Name})
	require.Equal(t, codes.NotFound, status.Code(err))

	for _, size := range []int32{1000, 73} {
		request := &apipb.ListSpaceMembersRequest{Parent: space.Name, PageSize: size}
		seen := make(map[string]bool)
		for {
			page, err := service.ListSpaceMembers(ownerCtx, request)
			require.NoError(t, err)
			require.NotEmpty(t, page.SpaceMembers)
			require.LessOrEqual(t, len(page.SpaceMembers), int(size))
			for _, member := range page.SpaceMembers {
				require.False(t, seen[member.User], "duplicate member %s", member.User)
				seen[member.User] = true
			}
			if page.NextPageToken == "" {
				break
			}
			request.PageToken = page.NextPageToken
		}
		require.Equal(t, want, seen)
	}
	start := time.Now().UTC().Truncate(time.Second).Add(48 * time.Hour)
	event, err := service.CreateScheduleEvent(ownerCtx, &apipb.CreateScheduleEventRequest{Parent: space.Name, Event: &apipb.ScheduleEvent{Title: "Campus exam", TimeZone: "UTC", StartTime: start.Format(time.RFC3339), EndTime: start.Add(time.Hour).Format(time.RFC3339)}})
	require.NoError(t, err)
	for _, id := range ids {
		_, err = service.SetScheduleReminder(userCtx(ctx, id), &apipb.SetScheduleReminderRequest{Parent: space.Name, Uid: event.Uid, Version: event.Version, Minutes: 60})
		require.NoError(t, err)
	}
	due := start.Unix() - 3600
	before := time.Now()
	for _, id := range ids {
		notices, err := service.Store.ListScheduleNotices(ctx, id, due)
		require.NoError(t, err)
		require.Len(t, notices, 1)
		require.Equal(t, due, notices[0].Due)
		require.Equal(t, event.Uid, notices[0].EventUID)
	}
	t.Logf("verified %d individual inboxes at the same deadline in %s", len(ids), time.Since(before))
	notices, err := service.Store.ListScheduleNotices(ctx, pending.ID, due)
	require.NoError(t, err)
	require.Empty(t, notices)
}
