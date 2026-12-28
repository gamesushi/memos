package api

import (
	"context"
	"strings"
	"unicode"
	"unicode/utf8"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	apipb "github.com/usememos/memos/proto/gen/api"
)

// GetFanPlans returns the caller's private plans in a single Space.
func (s *APIService) GetFanPlans(ctx context.Context, r *apipb.GetFanPlansRequest) (*apipb.GetFanPlansResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	plans, err := s.Store.GetFanPlans(ctx, m.SpaceID, u.ID)
	if err != nil {
		return nil, status.Error(codes.Internal, "could not load fan plans")
	}
	return &apipb.GetFanPlansResponse{Artists: plans.Artists, Attendance: plans.Attendance}, nil
}

// SetFanPlan updates only the signed-in member's preference.
func (s *APIService) SetFanPlan(ctx context.Context, r *apipb.SetFanPlanRequest) (*apipb.SetFanPlanResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	artist, uid := strings.TrimSpace(r.GetArtist()), r.GetEventUid()
	switch {
	case artist != "":
		if utf8.RuneCountInString(artist) > 160 || strings.IndexFunc(artist, unicode.IsControl) >= 0 || (r.Choice != "" && r.Choice != "FOLLOW") {
			return nil, status.Error(codes.InvalidArgument, "invalid artist or follow choice")
		}
	case uid != "" && len(uid) <= 32:
		switch r.Choice {
		case "", "INTERESTED", "TICKETED", "GOING", "ATTENDED":
		default:
			return nil, status.Error(codes.InvalidArgument, "invalid attendance choice")
		}
	default:
		return nil, status.Error(codes.InvalidArgument, "an artist or event is required")
	}
	ok, err := s.Store.SetFanPlan(ctx, m.SpaceID, u.ID, artist, uid, r.Choice)
	if err != nil {
		return nil, status.Error(codes.Internal, "could not save fan plan")
	}
	if !ok {
		return nil, status.Error(codes.NotFound, "event or membership unavailable")
	}
	return &apipb.SetFanPlanResponse{}, nil
}
