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

func TestScheduleFanProfile(t *testing.T) {
	ctx := t.Context()
	s := newIntegrationService(t)
	a := createSpaceTestUser(ctx, t, s, "profile-admin", store.RoleUser)
	b := createSpaceTestUser(ctx, t, s, "profile-fan", store.RoleUser)
	admin, fan := userCtx(ctx, a.ID), userCtx(ctx, b.ID)
	group, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Gigs"}})
	require.NoError(t, err)
	other, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Other"}})
	require.NoError(t, err)
	member := inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, group, apipb.SpaceMember_USER)
	target := BuildUserName(b.Username)
	read := func(actor context.Context, parent, user string, want codes.Code) *apipb.GetFanProfileResponse {
		t.Helper()
		data, err := s.GetFanProfile(actor, &apipb.GetFanProfileRequest{Parent: parent, User: user})
		require.Equal(t, want, status.Code(err), "%v", err)
		return data
	}
	share := func(level string, want codes.Code) {
		t.Helper()
		_, err := s.SetFanProfileSharing(fan, &apipb.SetFanProfileSharingRequest{Parent: group.Name, Visibility: level})
		require.Equal(t, want, status.Code(err), "%v", err)
	}
	add := func(date, description, choice string) string {
		t.Helper()
		start, err := time.Parse(time.RFC3339, date)
		require.NoError(t, err)
		e, err := s.CreateScheduleEvent(admin, &apipb.CreateScheduleEventRequest{Parent: group.Name, Event: &apipb.ScheduleEvent{Title: "Live", Location: "Arena", Description: description, TimeZone: "Asia/Tokyo", StartTime: date, EndTime: start.Add(time.Hour).Format(time.RFC3339)}})
		require.NoError(t, err)
		_, err = s.SetFanPlan(fan, &apipb.SetFanPlanRequest{Parent: group.Name, Target: &apipb.SetFanPlanRequest_EventUid{EventUid: e.Uid}, Choice: choice})
		require.NoError(t, err)
		return e.Uid
	}
	const concert = "[Fan event: concert]\nartists: 水樹奈々,水树奈奈、Nova\n\nnotes"
	uid := add("2023-12-31T16:00:00Z", concert, "ATTENDED")
	add("2023-01-02T04:00:00Z", "[Fan event: convention]\nartists: Nova\n\n", "ATTENDED")
	add("2023-01-03T04:00:00Z", "exam", "ATTENDED")
	add("2023-01-04T04:00:00Z", concert, "GOING")
	self := read(fan, group.Name, "", codes.OK)
	require.Equal(t, "PRIVATE", self.Visibility)
	require.Len(t, self.Periods, 3)
	require.Len(t, self.Visits, 2)
	require.Equal(t, "2024-01-01", self.Visits[0].Day)
	require.Equal(t, "2024", self.Periods[1].Year)
	require.Equal(t, []string{"水樹奈々", "Nova"}, self.Visits[0].Artists)
	totals := self.Periods[0]
	require.EqualValues(t, 2, totals.Shows)
	require.EqualValues(t, 2, totals.Artists)
	require.EqualValues(t, 1, totals.Venues)
	require.EqualValues(t, 2, totals.Checkins[0].Count)
	require.Equal(t, "Nova", totals.Performances[0].Name)
	require.EqualValues(t, 2, totals.Performances[0].Count)
	require.Empty(t, read(admin, group.Name, "", codes.OK).SharedMembers)
	read(admin, group.Name, target, codes.NotFound)
	share("PUBLIC", codes.InvalidArgument)
	share("SUMMARY", codes.OK)
	summary := read(admin, group.Name, target, codes.OK)
	require.Empty(t, summary.Visits)
	require.Empty(t, summary.SharedMembers)
	require.EqualValues(t, 2, summary.Periods[0].Shows)
	for _, p := range summary.Periods {
		require.Empty(t, p.Checkins)
		require.Empty(t, p.Performances)
	}
	require.Len(t, read(fan, group.Name, "", codes.OK).Visits, 2)
	require.Equal(t, target, read(admin, group.Name, "", codes.OK).SharedMembers[0].User)
	share("DETAILS", codes.OK)
	require.Len(t, read(admin, group.Name, target, codes.OK).Visits, 2)
	read(admin, other.Name, target, codes.NotFound)
	read(fan, other.Name, "", codes.NotFound)
	inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, other, apipb.SpaceMember_USER)
	read(admin, other.Name, target, codes.NotFound)
	require.Empty(t, read(fan, other.Name, "", codes.OK).Visits)
	_, err = s.UpdateScheduleEvent(admin, &apipb.UpdateScheduleEventRequest{Parent: group.Name, Uid: uid, Version: 1, Action: "CANCEL"})
	require.NoError(t, err)
	require.Len(t, read(admin, group.Name, target, codes.OK).Visits, 1)
	share("PRIVATE", codes.OK)
	read(admin, group.Name, target, codes.NotFound)
	share("DETAILS", codes.OK)
	_, err = s.DeleteSpaceMember(fan, &apipb.DeleteSpaceMemberRequest{Name: member.Name})
	require.NoError(t, err)
	read(admin, group.Name, target, codes.NotFound)
	inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, group, apipb.SpaceMember_USER)
	require.Equal(t, "PRIVATE", read(fan, group.Name, "", codes.OK).Visibility)
	read(admin, group.Name, target, codes.NotFound)
}
