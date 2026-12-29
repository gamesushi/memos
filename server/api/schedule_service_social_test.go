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

func TestScheduleFanSocial(t *testing.T) {
	ctx := t.Context()
	s := newIntegrationService(t)
	a := createSpaceTestUser(ctx, t, s, "social-admin", store.RoleUser)
	b := createSpaceTestUser(ctx, t, s, "social-host", store.RoleUser)
	c := createSpaceTestUser(ctx, t, s, "social-fan", store.RoleUser)
	admin, host, fan := userCtx(ctx, a.ID), userCtx(ctx, b.ID), userCtx(ctx, c.ID)
	group, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Social"}})
	require.NoError(t, err)
	other, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Other"}})
	require.NoError(t, err)
	inviteAndAcceptSpaceTestUser(ctx, t, s, a, b, group, apipb.SpaceMember_USER)
	member := inviteAndAcceptSpaceTestUser(ctx, t, s, a, c, group, apipb.SpaceMember_USER)
	parent := group.Name
	r := &apipb.ReserveFanMeetupRequest{Parent: parent, Place: "北口改札前", MeetingTime: time.Now().Add(-time.Hour).Format(time.RFC3339)}
	_, err = s.ReserveFanMeetup(host, r)
	require.Equal(t, codes.InvalidArgument, status.Code(err))
	r.MeetingTime = time.Now().Add(time.Hour).Format(time.RFC3339)
	f, err := s.ReserveFanMeetup(host, r)
	require.NoError(t, err)
	read := func(actor context.Context) *apipb.GetFanMeetupResponse {
		t.Helper()
		out, err := s.GetFanMeetup(actor, &apipb.GetFanMeetupRequest{Parent: parent, Uid: f.Uid})
		require.NoError(t, err)
		return out
	}
	act := func(actor context.Context, action, user string, want codes.Code) {
		t.Helper()
		_, err := s.UpdateFanMeetup(actor, &apipb.UpdateFanMeetupRequest{Parent: parent, Uid: f.Uid, Action: action, User: user})
		require.Equal(t, want, status.Code(err), "%v", err)
	}
	_, err = s.GetFanMeetup(host, &apipb.GetFanMeetupRequest{Parent: parent, Uid: f.Uid})
	require.Equal(t, codes.NotFound, status.Code(err))
	memo, err := s.CreateMemo(host, &apipb.CreateMemoRequest{MemoId: f.Uid, Memo: &apipb.Memo{Visibility: apipb.Visibility_SPACE, Space: &parent, Content: "#event/live\n\n`東京公演`\n\n#推し友/同行\n\n🔒\n\n本文"}})
	require.NoError(t, err)
	require.NotContains(t, memo.Content, r.Place)
	_, err = s.GetFanMeetup(admin, &apipb.GetFanMeetupRequest{Parent: other.Name, Uid: f.Uid})
	require.Equal(t, codes.NotFound, status.Code(err))
	require.Equal(t, r.Place, read(host).Place)
	require.Empty(t, read(admin).Place)
	name := BuildUserName(c.Username)
	act(fan, "APPLY", "", codes.OK)
	inbox := func(actor context.Context) map[string]*apipb.ScheduleNotice {
		t.Helper()
		out, err := s.ListScheduleNotices(actor, &apipb.ListScheduleNoticesRequest{})
		require.NoError(t, err)
		require.NotContains(t, out.String(), r.Place)
		require.NotContains(t, out.String(), "本文")
		items := map[string]*apipb.ScheduleNotice{}
		for _, n := range out.Notices {
			require.Equal(t, "Social", n.SpaceTitle)
			require.Equal(t, "東京公演", n.Title)
			require.Equal(t, memo.Name, n.Memo)
			items[n.Kind] = n
		}
		require.Len(t, items, len(out.Notices))
		return items
	}
	mark := func(actor context.Context, id string) {
		_, err := s.ReadScheduleNotices(actor, &apipb.ReadScheduleNoticesRequest{Ids: []string{id, id}})
		require.NoError(t, err)
	}
	require.Empty(t, inbox(fan))
	require.Empty(t, inbox(admin))
	request := inbox(host)["REQUEST"]
	require.NotNil(t, request)
	require.Equal(t, name, request.Actor)
	mark(admin, request.Id)
	require.False(t, inbox(host)["REQUEST"].Read)
	mark(host, request.Id)
	require.True(t, inbox(host)["REQUEST"].Read)
	act(fan, "APPLY", "", codes.FailedPrecondition)
	act(fan, "APPROVE", name, codes.PermissionDenied)
	act(admin, "APPROVE", name, codes.PermissionDenied)
	require.Empty(t, read(fan).Place)
	require.Empty(t, read(admin).Pending)
	require.Equal(t, []string{name}, read(host).Pending)
	act(host, "CLOSE", "", codes.OK)
	act(admin, "APPLY", "", codes.FailedPrecondition)
	act(host, "APPROVE", name, codes.OK)
	require.Nil(t, inbox(host)["REQUEST"])
	require.NotNil(t, inbox(host)["MEETUP"])
	granted := inbox(fan)
	require.Len(t, granted, 2)
	require.NotNil(t, granted["MEETUP"])
	require.NotNil(t, granted["APPROVED"])
	mark(fan, granted["MEETUP"].Id)
	require.True(t, inbox(fan)["MEETUP"].Read)
	require.False(t, inbox(fan)["APPROVED"].Read)
	require.False(t, inbox(host)["MEETUP"].Read)
	require.Equal(t, r.Place, read(fan).Place)
	require.Equal(t, []string{name}, read(admin).Approved)
	require.Empty(t, read(admin).Place)
	act(fan, "WITHDRAW", "", codes.OK)
	require.Empty(t, read(fan).Place)
	require.Empty(t, inbox(host))
	require.Empty(t, inbox(fan))
	act(host, "REOPEN", "", codes.OK)
	act(admin, "APPLY", "", codes.OK)
	act(host, "DECLINE", BuildUserName(a.Username), codes.OK)
	require.NotNil(t, inbox(admin)["DECLINED"])
	require.Empty(t, inbox(host))
	require.Equal(t, "DECLINED", read(admin).MyStatus)
	require.Empty(t, read(admin).Place)
	act(fan, "APPLY", "", codes.OK)
	act(host, "APPROVE", name, codes.OK)
	require.False(t, inbox(fan)["MEETUP"].Read)
	follow := func(actor context.Context, artist, choice string) {
		_, err := s.SetFanPlan(actor, &apipb.SetFanPlanRequest{Parent: parent, Target: &apipb.SetFanPlanRequest_Artist{Artist: artist}, Choice: choice})
		require.NoError(t, err)
	}
	list := func(actor context.Context) *apipb.ListFanCardsResponse {
		out, err := s.ListFanCards(actor, &apipb.ListFanCardsRequest{Parent: parent})
		require.NoError(t, err)
		return out
	}
	follow(fan, "水樹奈々", "FOLLOW")
	follow(fan, "Secret", "FOLLOW")
	follow(host, "Nana Mizuki", "FOLLOW")
	require.Empty(t, list(host).Cards)
	card := &apipb.SetFanCardRequest{Parent: parent, Introduction: "こんにちは", Artists: []string{"水樹奈々"}}
	_, err = s.SetFanCard(fan, card)
	require.NoError(t, err)
	card.Artists = []string{"Unknown"}
	_, err = s.SetFanCard(fan, card)
	require.Equal(t, codes.FailedPrecondition, status.Code(err))
	view := list(host)
	require.Len(t, view.Cards, 1)
	require.Equal(t, []string{"水樹奈々"}, view.Cards[0].CommonArtists)
	require.NotContains(t, view.String(), "Secret")
	require.Empty(t, list(admin).Cards[0].CommonArtists)
	sub := &apipb.SetFanFollowingRequest{Parent: parent, User: BuildUserName(c.Username), Follow: true}
	_, err = s.SetFanFollowing(host, sub)
	require.Equal(t, codes.FailedPrecondition, status.Code(err))
	card.AllowFollow = true
	card.Artists = []string{"水樹奈々"}
	_, err = s.SetFanCard(fan, card)
	require.NoError(t, err)
	_, err = s.SetFanFollowing(fan, sub)
	require.Equal(t, codes.InvalidArgument, status.Code(err))
	_, err = s.SetFanFollowing(host, sub)
	require.NoError(t, err)
	require.True(t, list(host).Cards[0].IsFollowing)
	require.False(t, list(admin).Cards[0].IsFollowing)
	require.False(t, list(fan).Cards[0].IsFollowing)
	sub.Parent = other.Name
	_, err = s.SetFanFollowing(admin, sub)
	require.Equal(t, codes.FailedPrecondition, status.Code(err))
	sub.Parent = parent
	follow(fan, "水樹奈々", "")
	require.Empty(t, list(host).Cards)
	card.Artists = []string{"Secret"}
	_, err = s.SetFanCard(fan, card)
	require.NoError(t, err)
	require.False(t, list(host).Cards[0].IsFollowing)
	_, err = s.SetFanFollowing(host, sub)
	require.NoError(t, err)
	_, err = s.SetFanCard(fan, &apipb.SetFanCardRequest{Parent: parent})
	require.NoError(t, err)
	require.Empty(t, list(host).Cards)
	_, err = s.SetFanCard(fan, card)
	require.NoError(t, err)
	require.False(t, list(host).Cards[0].IsFollowing)
	_, err = s.SetFanFollowing(host, sub)
	require.NoError(t, err)
	_, err = s.DeleteSpaceMember(fan, &apipb.DeleteSpaceMemberRequest{Name: member.Name})
	require.NoError(t, err)
	inviteAndAcceptSpaceTestUser(ctx, t, s, a, c, group, apipb.SpaceMember_USER)
	require.Empty(t, list(host).Cards)
	require.Empty(t, read(fan).Place)
	require.Empty(t, read(fan).MyStatus)
	require.Empty(t, inbox(fan))
	require.Empty(t, inbox(host))
	follow(fan, "Secret", "FOLLOW")
	_, err = s.SetFanCard(fan, card)
	require.NoError(t, err)
	require.False(t, list(host).Cards[0].IsFollowing)
}
