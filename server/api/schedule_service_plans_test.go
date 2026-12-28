package api

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestPrivateFanPlans(t *testing.T) {
	ctx := context.Background()
	s := newIntegrationService(t)
	a := createSpaceTestUser(ctx, t, s, "music-admin", store.RoleUser)
	b := createSpaceTestUser(ctx, t, s, "cosplayer", store.RoleUser)
	admin, user := userCtx(ctx, a.ID), userCtx(ctx, b.ID)
	space, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Fan club"}})
	require.NoError(t, err)
	get := func(actor context.Context) *apipb.GetFanPlansResponse {
		plans, err := s.GetFanPlans(actor, &apipb.GetFanPlansRequest{Parent: space.Name})
		require.NoError(t, err)
		return plans
	}
	follow := &apipb.SetFanPlanRequest{Parent: space.Name, Target: &apipb.SetFanPlanRequest_Artist{Artist: "水樹奈々"}, Choice: "FOLLOW"}
	set := func(plan *apipb.SetFanPlanRequest, want codes.Code) {
		_, err := s.SetFanPlan(user, plan)
		require.Equal(t, want, status.Code(err), "%v", err)
	}
	set(follow, codes.NotFound)
	membership := inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, space, apipb.SpaceMember_USER)
	set(follow, codes.OK)
	set(follow, codes.OK)
	require.Equal(t, []string{"水樹奈々"}, get(user).Artists)
	follow.Choice = ""
	set(follow, codes.OK)
	require.Empty(t, get(user).Artists)
	follow.Choice = "FOLLOW"
	set(follow, codes.OK)
	draft := &apipb.ScheduleEvent{Title: "Stage", TimeZone: "Asia/Tokyo", StartTime: "2027-01-23T08:30:00Z", EndTime: "2027-01-23T11:30:00Z"}
	create := func(actor context.Context, parent string) string {
		event, err := s.CreateScheduleEvent(actor, &apipb.CreateScheduleEventRequest{Parent: parent, Event: draft})
		require.NoError(t, err)
		return event.Uid
	}
	other, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Other"}})
	require.NoError(t, err)
	attend := func(uid, choice string, want codes.Code) {
		set(&apipb.SetFanPlanRequest{Parent: space.Name, Target: &apipb.SetFanPlanRequest_EventUid{EventUid: uid}, Choice: choice}, want)
	}
	recommend := func(actor context.Context) *apipb.ListScheduleCatalogResponse {
		res, err := s.ListScheduleCatalog(actor, &apipb.ListScheduleCatalogRequest{Parent: space.Name, View: "RECOMMENDED"})
		require.NoError(t, err)
		return res
	}
	future := time.Now().Add(72 * time.Hour)
	draft.StartTime = future.Format(time.RFC3339)
	draft.EndTime = future.Add(time.Hour).Format(time.RFC3339)
	draft.Description = "[Fan event: concert]\nartists: 水樹奈々\n\n"
	show := create(admin, space.Name)
	attend(show, "ATTENDED", codes.NotFound)
	require.Equal(t, "FOLLOW", recommend(user).Events[0].MatchReason)
	require.Equal(t, "event/"+show, recommend(user).Events[0].DiscussionTag)
	require.Equal(t, "UPCOMING", recommend(admin).Events[0].MatchReason)
	require.Empty(t, recommend(admin).Topics)
	attend(create(admin, other.Name), "GOING", codes.NotFound)
	attend(create(user, space.Name), "GOING", codes.NotFound)
	uid := create(admin, space.Name)
	attend(uid, "FOLLOW", codes.InvalidArgument)
	for _, choice := range []string{"INTERESTED", "TICKETED", "GOING"} {
		attend(uid, choice, codes.OK)
		require.Equal(t, map[string]string{uid: choice}, get(user).Attendance)
	}
	require.Empty(t, get(admin).Artists)
	require.Empty(t, get(admin).Attendance)
	attend(uid, "", codes.OK)
	require.Empty(t, get(user).Attendance)
	attend(uid, "GOING", codes.OK)
	_, err = s.UpdateScheduleEvent(admin, &apipb.UpdateScheduleEventRequest{Parent: space.Name, Uid: uid, Version: 1, Action: "CANCEL"})
	require.NoError(t, err)
	require.Empty(t, get(user).Attendance)
	attend(uid, "GOING", codes.NotFound)
	_, err = s.DeleteSpaceMember(user, &apipb.DeleteSpaceMemberRequest{Name: membership.Name})
	require.NoError(t, err)
	_, err = s.ListScheduleCatalog(user, &apipb.ListScheduleCatalogRequest{Parent: space.Name, View: "RECOMMENDED"})
	require.Equal(t, codes.NotFound, status.Code(err))
	inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, space, apipb.SpaceMember_USER)
	require.Empty(t, get(user).Artists)
}
