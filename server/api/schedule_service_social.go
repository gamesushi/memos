package api

import (
	"context"
	"database/sql"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/pkg/errors"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func fanText(value string, maxLen int) bool {
	return utf8.RuneCountInString(value) <= maxLen && strings.IndexFunc(value, unicode.IsControl) < 0
}

// ReserveFanMeetup generates the memo ID without sending the place through the memo pipeline.
func (s *APIService) ReserveFanMeetup(ctx context.Context, r *apipb.ReserveFanMeetupRequest) (*apipb.ReserveFanMeetupResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	place := strings.TrimSpace(r.Place)
	meeting, err := time.Parse(time.RFC3339, r.MeetingTime)
	if err != nil || meeting.Unix() <= time.Now().Unix() || place == "" || !fanText(place, 120) {
		return nil, status.Error(codes.InvalidArgument, "invalid place or meeting time")
	}
	uid, err := ValidateAndGenerateUID("")
	if err != nil {
		return nil, err
	}
	ok, err := s.Store.ReserveFanMeetup(ctx, store.FanMeetup{UID: uid, SpaceID: m.SpaceID, HostID: u.ID, Meeting: meeting.Unix(), Place: place})
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot reserve meetup")
	}
	if !ok {
		return nil, status.Error(codes.NotFound, "membership unavailable")
	}
	return &apipb.ReserveFanMeetupResponse{Uid: uid}, nil
}

func fanMeetupError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, sql.ErrNoRows):
		return status.Error(codes.NotFound, "meetup unavailable")
	case errors.Is(err, schedule.ErrMeetupForbidden):
		return status.Error(codes.PermissionDenied, "meetup action forbidden")
	case errors.Is(err, schedule.ErrMeetupState):
		return status.Error(codes.FailedPrecondition, "meetup action unavailable")
	default:
		return status.Error(codes.Internal, "cannot access meetup")
	}
}

// GetFanMeetup never returns pending names to peers or a place to unapproved applicants.
func (s *APIService) GetFanMeetup(ctx context.Context, r *apipb.GetFanMeetupRequest) (*apipb.GetFanMeetupResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	var out *apipb.GetFanMeetupResponse
	err = s.Store.WithFanMeetup(ctx, m.SpaceID, u.ID, r.Uid, func(f *store.FanMeetup) (*store.FanMeetupChange, error) {
		out = &apipb.GetFanMeetupResponse{MeetingTime: time.Unix(f.Meeting, 0).UTC().Format(time.RFC3339), Host: u.ID == f.HostID, Closed: f.Closed || time.Now().Unix() >= f.Meeting}
		for _, a := range f.Applications {
			if a.UserID == u.ID {
				out.MyStatus = a.Decision
			}
			if a.Decision == "APPROVED" {
				out.Approved = append(out.Approved, BuildUserName(a.Username))
			}
			if out.Host && a.Decision == "PENDING" {
				out.Pending = append(out.Pending, BuildUserName(a.Username))
			}
		}
		if out.Host || out.MyStatus == "APPROVED" {
			out.Place = f.Place
		}
		return nil, nil
	})
	if err != nil {
		return nil, fanMeetupError(err)
	}
	return out, nil
}

// UpdateFanMeetup authorizes the action against the current roster, not reaction counts.
func (s *APIService) UpdateFanMeetup(ctx context.Context, r *apipb.UpdateFanMeetupRequest) (*apipb.UpdateFanMeetupResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	var target string
	if r.User != "" {
		target, err = parseUsernameFromName(r.User)
		if err != nil {
			return nil, status.Error(codes.InvalidArgument, "invalid applicant")
		}
	}
	err = s.Store.WithFanMeetup(ctx, m.SpaceID, u.ID, r.Uid, func(f *store.FanMeetup) (*store.FanMeetupChange, error) {
		return schedule.MeetupTransition(f, u.ID, r.Action, target, time.Now().Unix())
	})
	if err != nil {
		return nil, fanMeetupError(err)
	}
	return &apipb.UpdateFanMeetupResponse{}, nil
}

// ListFanCards returns the caller's private choices alongside member-approved cards.
func (s *APIService) ListFanCards(ctx context.Context, r *apipb.ListFanCardsRequest) (*apipb.ListFanCardsResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	cards, follows, err := s.Store.ListFanCards(ctx, m.SpaceID, u.ID)
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot load fan cards")
	}
	out := &apipb.ListFanCardsResponse{Following: follows}
	for _, c := range cards {
		card := &apipb.FanCard{
			Member:       &apipb.FanProfileMember{User: BuildUserName(c.Username), Nickname: c.Nickname},
			Introduction: c.Introduction, Artists: c.Artists, CommonArtists: c.Common,
			AllowFollow: c.AllowFollow, IsFollowing: c.Following, SharedConcertCount: c.ConcertCount,
		}
		for _, concert := range c.Concerts {
			card.SharedConcerts = append(card.SharedConcerts, &apipb.SharedConcert{
				Title: concert.Title, StartTime: time.Unix(concert.Start, 0).UTC().Format(time.RFC3339),
			})
		}
		out.Cards = append(out.Cards, card)
	}
	return out, nil
}

// SetFanFollowing changes only the caller's subscription within the selected group.
func (s *APIService) SetFanFollowing(ctx context.Context, r *apipb.SetFanFollowingRequest) (*apipb.SetFanFollowingResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	target, err := parseUsernameFromName(r.User)
	if err != nil || target == u.Username {
		return nil, status.Error(codes.InvalidArgument, "invalid fan card")
	}
	err = s.Store.SetFanFollowing(ctx, m.SpaceID, u.ID, target, r.Follow)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, status.Error(codes.FailedPrecondition, "fan card unavailable")
	}
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot update fan subscription")
	}
	return &apipb.SetFanFollowingResponse{}, nil
}

// SetFanCard changes only the caller's selections and never changes history visibility.
func (s *APIService) SetFanCard(ctx context.Context, r *apipb.SetFanCardRequest) (*apipb.SetFanCardResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	intro := strings.TrimSpace(r.Introduction)
	if len(r.Artists) > 5 || !fanText(intro, 120) {
		return nil, status.Error(codes.InvalidArgument, "invalid fan card")
	}
	seen := map[string]bool{}
	for _, artist := range r.Artists {
		if seen[artist] || strings.TrimSpace(artist) == "" || !fanText(artist, 160) {
			return nil, status.Error(codes.InvalidArgument, "invalid artist selection")
		}
		seen[artist] = true
	}
	err = s.Store.SetFanCard(ctx, m.SpaceID, u.ID, intro, r.Artists, r.AllowFollow)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, status.Error(codes.FailedPrecondition, "follow selection has changed")
	}
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot save fan card")
	}
	return &apipb.SetFanCardResponse{}, nil
}
