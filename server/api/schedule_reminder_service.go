package api

import (
	"context"
	"strconv"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

// SetScheduleReminder changes only the caller's own reminder for this series.
func (s *APIService) SetScheduleReminder(ctx context.Context, r *apipb.SetScheduleReminderRequest) (*apipb.SetScheduleReminderResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	if r.Minutes < 0 || r.Minutes > 10080 || r.Uid == "" || r.Version < 1 {
		return nil, status.Error(codes.InvalidArgument, "invalid event or reminder interval")
	}
	ok, err := s.Store.SetScheduleReminder(ctx, m.SpaceID, u.ID, r.Uid, r.Version, r.Minutes, time.Now().Unix())
	if err != nil {
		return nil, status.Error(codes.Internal, "could not save reminder")
	}
	if !ok {
		return nil, status.Error(codes.Aborted, "event or membership changed")
	}
	return &apipb.SetScheduleReminderResponse{}, nil
}

// ListScheduleNotices returns the caller's due reminders and change notices.
func (s *APIService) ListScheduleNotices(ctx context.Context, _ *apipb.ListScheduleNoticesRequest) (*apipb.ListScheduleNoticesResponse, error) {
	u, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	notices, err := s.Store.ListScheduleNotices(ctx, u.ID, time.Now().Unix())
	if err != nil {
		return nil, status.Error(codes.Internal, "could not list schedule notices")
	}
	out := &apipb.ListScheduleNoticesResponse{PushPublicKey: schedule.LoadPushConfig().PublicKey}
	if out.PushPublicKey != "" {
		out.PushEnabled, err = s.Store.HasScheduleDevice(ctx, u.ID)
		if err != nil {
			return nil, status.Error(codes.Internal, "could not load push settings")
		}
	}
	for _, n := range notices {
		out.Notices = append(out.Notices, &apipb.ScheduleNotice{Id: strconv.FormatInt(n.ID, 10), Space: buildSpaceName(n.SpaceUID), EventUid: n.EventUID, Title: n.Title, Kind: n.Kind, Read: n.Read, StartTime: time.Unix(n.Start, 0).UTC().Format(time.RFC3339), DeliveryTime: time.Unix(n.Due, 0).UTC().Format(time.RFC3339)})
	}
	return out, nil
}

// ReadScheduleNotices marks delivered notices as read.
func (s *APIService) ReadScheduleNotices(ctx context.Context, r *apipb.ReadScheduleNoticesRequest) (*apipb.ReadScheduleNoticesResponse, error) {
	u, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	if len(r.Ids) > 1000 {
		return nil, status.Error(codes.InvalidArgument, "too many notices")
	}
	ids := make([]int64, 0, len(r.Ids))
	for _, value := range r.Ids {
		id, err := strconv.ParseInt(value, 10, 64)
		if err != nil || id <= 0 {
			return nil, status.Error(codes.InvalidArgument, "invalid notice")
		}
		ids = append(ids, id)
	}
	if err := s.Store.ReadScheduleNotices(ctx, u.ID, ids, time.Now().Unix()); err != nil {
		return nil, status.Error(codes.Internal, "could not mark notices as read")
	}
	return &apipb.ReadScheduleNoticesResponse{}, nil
}

// SetSchedulePush enables one browser per account or revokes the existing endpoint.
func (s *APIService) SetSchedulePush(ctx context.Context, r *apipb.SetSchedulePushRequest) (*apipb.SetSchedulePushResponse, error) {
	u, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	var d *store.ScheduleDevice
	if r.Endpoint != "" {
		if schedule.LoadPushConfig().PublicKey == "" {
			return nil, status.Error(codes.FailedPrecondition, "push is not configured")
		}
		d = &store.ScheduleDevice{Endpoint: r.Endpoint, Auth: r.Auth, P256dh: r.P256Dh}
		if !schedule.ValidDevice(*d) {
			return nil, status.Error(codes.InvalidArgument, "unsupported push subscription")
		}
	}
	if err := s.Store.SetScheduleDevice(ctx, u.ID, d, time.Now().Unix()); err != nil {
		return nil, status.Error(codes.Internal, "could not update device")
	}
	return &apipb.SetSchedulePushResponse{}, nil
}
