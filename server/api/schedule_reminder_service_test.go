package api

import (
	"context"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestScheduleReminderLifecycle(t *testing.T) {
	ctx := context.Background()
	s := newIntegrationService(t)
	a := createSpaceTestUser(ctx, t, s, "admin-user", store.RoleUser)
	b := createSpaceTestUser(ctx, t, s, "subscriber", store.RoleUser)
	admin, member := userCtx(ctx, a.ID), userCtx(ctx, b.ID)
	space, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Group"}})
	require.NoError(t, err)
	first := time.Now().UTC().Truncate(time.Second).Add(48 * time.Hour)
	draft := &apipb.ScheduleEvent{Title: "Concert", TimeZone: "UTC", WeeklyCount: 2, StartTime: first.Format(time.RFC3339), EndTime: first.Add(time.Hour).Format(time.RFC3339)}
	e, err := s.CreateScheduleEvent(admin, &apipb.CreateScheduleEventRequest{Parent: space.Name, Event: draft})
	require.NoError(t, err)
	r := &apipb.SetScheduleReminderRequest{Parent: space.Name, Uid: e.Uid, Version: 1, Minutes: 10}
	_, err = s.SetScheduleReminder(member, r)
	require.Equal(t, codes.NotFound, status.Code(err))
	membership := inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, space, apipb.SpaceMember_USER)
	set := func(minutes int32) {
		t.Helper()
		r.Minutes = minutes
		_, err := s.SetScheduleReminder(member, r)
		require.NoError(t, err)
	}
	list := func(at int64, n int) []store.ScheduleNotice {
		t.Helper()
		notices, err := s.Store.ListScheduleNotices(ctx, b.ID, at)
		require.NoError(t, err)
		require.Len(t, notices, n)
		return notices
	}
	set(10)
	set(10)
	due := first.Unix() - 600
	list(due-1, 0)
	list(due, 1)
	list(due+7*86400, 2)
	require.NoError(t, s.Store.SetScheduleDevice(ctx, b.ID, &store.ScheduleDevice{Endpoint: "https://fcm.googleapis.com/example", Auth: "test", P256dh: "test"}, due-1))
	ids, err := s.Store.DueSchedulePushes(ctx, due)
	require.NoError(t, err)
	require.Len(t, ids, 1)
	claimed, err := s.Store.ClaimSchedulePush(ctx, ids[0], due)
	require.NoError(t, err)
	require.NotNil(t, claimed)
	duplicate, err := s.Store.ClaimSchedulePush(ctx, ids[0], due)
	require.NoError(t, err)
	require.Nil(t, duplicate)
	require.NoError(t, s.Store.FinishSchedulePush(ctx, claimed, due+60, false))
	ids, err = s.Store.DueSchedulePushes(ctx, due+59)
	require.NoError(t, err)
	require.Empty(t, ids)
	ids, err = s.Store.DueSchedulePushes(ctx, due+60)
	require.NoError(t, err)
	require.Len(t, ids, 1)
	claimed, err = s.Store.ClaimSchedulePush(ctx, ids[0], due+60)
	require.NoError(t, err)
	require.NotNil(t, claimed)
	require.NoError(t, s.Store.FinishSchedulePush(ctx, claimed, 0, true))
	enabled, err := s.Store.HasScheduleDevice(ctx, b.ID)
	require.NoError(t, err)
	require.False(t, enabled)
	set(0)
	list(due, 0)
	set(60)
	request := &apipb.ListScheduleEventsRequest{Parent: space.Name, StartTime: e.StartTime, EndTime: e.EndTime}
	for c, want := range map[context.Context]int32{admin: 0, member: 60} {
		resp, err := s.ListScheduleEvents(c, request)
		require.NoError(t, err)
		require.Len(t, resp.Events, 1)
		require.Equal(t, want, resp.Events[0].ReminderMinutes)
	}
	draft.StartTime = first.Add(2 * time.Hour).Format(time.RFC3339)
	draft.EndTime = first.Add(3 * time.Hour).Format(time.RFC3339)
	action := &apipb.UpdateScheduleEventRequest{Parent: space.Name, Uid: e.Uid, Action: "EDIT", Version: 1, Event: draft}
	_, err = s.UpdateScheduleEvent(admin, action)
	require.NoError(t, err)
	change := list(due, 1)[0]
	require.Equal(t, "CHANGED", change.Kind)
	list(first.Unix()+3600, 2)
	read := &apipb.ReadScheduleNoticesRequest{Ids: []string{strconv.FormatInt(change.ID, 10)}}
	_, err = s.ReadScheduleNotices(admin, read)
	require.NoError(t, err)
	require.False(t, list(due, 1)[0].Read)
	_, err = s.ReadScheduleNotices(member, read)
	require.NoError(t, err)
	require.True(t, list(due, 1)[0].Read)
	action.Action = "CANCEL"
	action.Version = 2
	_, err = s.UpdateScheduleEvent(admin, action)
	require.NoError(t, err)
	require.Equal(t, "CANCELLED", list(due+14*86400, 1)[0].Kind)
	_, err = s.DeleteSpaceMember(member, &apipb.DeleteSpaceMemberRequest{Name: membership.Name})
	require.NoError(t, err)
	list(due+14*86400, 0)
	inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, space, apipb.SpaceMember_USER)
	list(due+14*86400, 0)
}
