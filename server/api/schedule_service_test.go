package api

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestScheduleModeration(t *testing.T) {
	ctx := context.Background()
	s := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, s, "leader", store.RoleUser)
	author := createSpaceTestUser(ctx, t, s, "writer", store.RoleUser)
	reader := createSpaceTestUser(ctx, t, s, "reader", store.RoleUser)
	admin, member, other := userCtx(ctx, owner.ID), userCtx(ctx, author.ID), userCtx(ctx, reader.ID)
	space, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Exam"}})
	require.NoError(t, err)
	inviteAndAcceptSpaceTestUser(ctx, t, s, owner, author, space, apipb.SpaceMember_USER)
	input := &apipb.CreateScheduleEventRequest{Parent: space.Name, Event: &apipb.ScheduleEvent{
		Title: "Exam", Location: "A", StartTime: "2027-03-07T09:00:00-05:00", EndTime: "2027-03-07T11:00:00-05:00", TimeZone: "America/New_York", WeeklyCount: 3, State: "PUBLISHED", Creator: "users/leader"}}
	_, err = s.CreateScheduleEvent(other, input)
	require.Equal(t, codes.NotFound, status.Code(err))
	inviteAndAcceptSpaceTestUser(ctx, t, s, owner, reader, space, apipb.SpaceMember_USER)
	draft, err := s.CreateScheduleEvent(member, input)
	require.NoError(t, err)
	require.Equal(t, "PENDING", draft.State)
	require.Equal(t, BuildUserName(author.Username), draft.Creator)
	list := func(c context.Context, queue bool, n int) []*apipb.ScheduleEvent {
		t.Helper()
		response, err := s.ListScheduleEvents(c, &apipb.ListScheduleEventsRequest{Parent: space.Name, StartTime: "2027-03-07T16:00:00Z", EndTime: "2027-03-21T13:00:00Z", Submissions: queue})
		require.NoError(t, err)
		require.Len(t, response.Events, n)
		return response.Events
	}
	list(member, true, 1)
	list(admin, true, 1)
	list(other, true, 0)
	list(other, false, 0)
	action := &apipb.UpdateScheduleEventRequest{Parent: space.Name, Uid: draft.Uid, Action: "APPROVE", Version: 1}
	_, err = s.UpdateScheduleEvent(member, action)
	require.Equal(t, codes.PermissionDenied, status.Code(err))
	_, err = s.UpdateScheduleEvent(admin, action)
	require.NoError(t, err)
	_, err = s.UpdateScheduleEvent(admin, action)
	require.Equal(t, codes.Aborted, status.Code(err))
	list(member, true, 0)
	require.Equal(t, []string{"2027-03-14T13:00:00Z"}, list(other, false, 1)[0].OccurrenceStarts)
	action.Action, action.Version, action.Event = "EDIT", 2, input.Event
	input.Event.Location = "B"
	_, err = s.UpdateScheduleEvent(admin, action)
	require.NoError(t, err)
	require.Equal(t, "B", list(other, false, 1)[0].Location)
	action.Action, action.Version = "CANCEL", 3
	_, err = s.UpdateScheduleEvent(admin, action)
	require.NoError(t, err)
	list(other, false, 0)
	direct, err := s.CreateScheduleEvent(admin, input)
	require.NoError(t, err)
	require.Equal(t, "PUBLISHED", direct.State)
	draft, err = s.CreateScheduleEvent(member, input)
	require.NoError(t, err)
	action.Action, action.Version, action.Uid, action.ReviewNote = "REJECT", 1, draft.Uid, "Please confirm room"
	_, err = s.UpdateScheduleEvent(admin, action)
	require.NoError(t, err)
	require.Equal(t, action.ReviewNote, list(member, true, 1)[0].ReviewNote)
	list(other, true, 0)
	list(other, false, 1)
	input.Event.WeeklyCount = 53
	_, err = s.CreateScheduleEvent(admin, input)
	require.Equal(t, codes.InvalidArgument, status.Code(err))
}
