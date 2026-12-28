package api

import (
	"context"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

// GetFanProfile exposes an opted-in profile only to members of the same space.
func (s *APIService) GetFanProfile(ctx context.Context, r *apipb.GetFanProfileRequest) (*apipb.GetFanProfileResponse, error) {
	viewer, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	target := viewer
	if r.User != "" && r.User != BuildUserName(viewer.Username) {
		if _, err := parseUsernameFromName(r.User); err != nil {
			return nil, status.Error(codes.InvalidArgument, "invalid profile user")
		}
		target, err = ResolveUserByName(ctx, s.Store, r.User)
		if err != nil {
			return nil, status.Error(codes.Internal, "cannot resolve profile")
		}
		if target == nil || target.RowStatus != store.Normal {
			return nil, status.Error(codes.NotFound, "profile unavailable")
		}
	}
	data, err := s.Store.ReadFanProfile(ctx, m.SpaceID, viewer.ID, target.ID, time.Now().Unix())
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot load profile")
	}
	if data == nil {
		return nil, status.Error(codes.NotFound, "profile unavailable")
	}
	owner := viewer.ID == target.ID
	periods, visits, err := schedule.FanHistory(data, owner)
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot read show history")
	}
	member := func(u *store.User) *apipb.FanProfileMember {
		return &apipb.FanProfileMember{User: BuildUserName(u.Username), Nickname: u.Nickname}
	}
	response := &apipb.GetFanProfileResponse{Member: member(target), Visibility: data.Visibility}
	if owner {
		users, err := s.Store.SharedFanProfiles(ctx, m.SpaceID, viewer.ID)
		if err != nil {
			return nil, status.Error(codes.Internal, "cannot load shared profiles")
		}
		for i := range users {
			response.SharedMembers = append(response.SharedMembers, member(&users[i]))
		}
	}
	counts := func(rows []schedule.ProfileCount) []*apipb.FanProfileCount {
		var result []*apipb.FanProfileCount
		for _, row := range rows {
			result = append(result, &apipb.FanProfileCount{Name: row.Name, Count: int32(row.Count)})
		}
		return result
	}
	for _, p := range periods {
		response.Periods = append(response.Periods, &apipb.FanProfilePeriod{Year: p.Year, Shows: int32(p.Shows), Artists: int32(p.Artists), Venues: int32(p.Venues), Performances: counts(p.Performances), Checkins: counts(p.Checkins)})
	}
	for _, v := range visits {
		response.Visits = append(response.Visits, &apipb.FanProfileVisit{Uid: v.UID, Title: v.Title, Day: v.Day, StartTime: feedTime(v.Start), Venue: v.Venue, Artists: v.Artists, Series: v.Series})
	}
	return response, nil
}

// SetFanProfileSharing applies a visibility choice only to the caller's current membership.
func (s *APIService) SetFanProfileSharing(ctx context.Context, r *apipb.SetFanProfileSharingRequest) (*apipb.SetFanProfileSharingResponse, error) {
	viewer, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	switch r.Visibility {
	case "PRIVATE", "SUMMARY", "DETAILS":
	default:
		return nil, status.Error(codes.InvalidArgument, "invalid profile visibility")
	}
	ok, err := s.Store.SetFanProfileSharing(ctx, m.SpaceID, viewer.ID, r.Visibility)
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot save profile visibility")
	}
	if !ok {
		return nil, status.Error(codes.NotFound, "membership unavailable")
	}
	return &apipb.SetFanProfileSharingResponse{}, nil
}
