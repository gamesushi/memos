package api

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/lithammer/shortuuid/v4"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func (s *APIService) scheduleActor(ctx context.Context, parent string) (*store.User, *store.SpaceMember, error) {
	u, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, nil, err
	}
	_, m, err := s.resolveMemberSpace(ctx, parent, u)
	return u, m, err
}

func scheduleTimes(start, end string) (int64, int64, error) {
	a, err1 := time.Parse(time.RFC3339, start)
	b, err2 := time.Parse(time.RFC3339, end)
	if err1 != nil || err2 != nil || a.Unix() >= b.Unix() {
		return 0, 0, status.Error(codes.InvalidArgument, "expected increasing RFC3339 times")
	}
	return a.Unix(), b.Unix(), nil
}

func setScheduleDraft(e *store.ScheduleEvent, in *apipb.ScheduleEvent) error {
	start, end, err := scheduleTimes(in.GetStartTime(), in.GetEndTime())
	if err != nil {
		return err
	}
	e.Title, e.Description, e.Location = in.Title, in.Description, in.Location
	e.Start, e.End, e.WeeklyCount, e.TimeZone = start, end, in.WeeklyCount, in.TimeZone
	if err := schedule.Validate(e); err != nil {
		return status.Error(codes.InvalidArgument, err.Error())
	}
	return nil
}

func scheduleMessage(e *store.ScheduleEvent, creator string) *apipb.ScheduleEvent {
	return &apipb.ScheduleEvent{Uid: e.UID, Title: e.Title, Description: e.Description, Location: e.Location, Creator: creator,
		StartTime: time.Unix(e.Start, 0).UTC().Format(time.RFC3339), EndTime: time.Unix(e.End, 0).UTC().Format(time.RFC3339),
		TimeZone: e.TimeZone, WeeklyCount: e.WeeklyCount, State: e.State, Version: e.Version, ReviewNote: e.ReviewNote}
}

// CreateScheduleEvent derives publication rights solely from active membership.
func (s *APIService) CreateScheduleEvent(ctx context.Context, r *apipb.CreateScheduleEventRequest) (*apipb.ScheduleEvent, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	e := &store.ScheduleEvent{UID: shortuuid.New(), CreatorID: u.ID, SpaceID: m.SpaceID, Version: 1, State: "PENDING"}
	if m.Role == store.SpaceMemberRoleAdmin {
		e.State = "PUBLISHED"
	}
	if err := setScheduleDraft(e, r.Event); err != nil {
		return nil, err
	}
	if e.State == "PUBLISHED" {
		e.Artists = schedule.Artists(e.Description)
	}
	ok, err := s.Store.CreateScheduleEvent(ctx, e, m.Role)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to create schedule event")
	}
	if !ok {
		return nil, status.Error(codes.Aborted, "membership changed")
	}
	return scheduleMessage(e, BuildUserName(u.Username)), nil
}

// ListScheduleEvents separates the private review queue from published occurrences.
func (s *APIService) ListScheduleEvents(ctx context.Context, r *apipb.ListScheduleEventsRequest) (*apipb.ListScheduleEventsResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	f := store.FindScheduleEvents{ViewerID: u.ID, SpaceID: m.SpaceID, Submissions: r.Submissions}
	if !r.Submissions {
		f.Start, f.End, err = scheduleTimes(r.StartTime, r.EndTime)
		if err != nil {
			return nil, err
		}
		if f.End-f.Start > 93*86400 {
			return nil, status.Error(codes.InvalidArgument, "window exceeds 93 days")
		}
	}
	events, err := s.Store.ListScheduleEvents(ctx, f)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to list events")
	}
	out := &apipb.ListScheduleEventsResponse{}
	names := map[int32]string{}
	var ids []int32
	for _, e := range events {
		if _, seen := names[e.CreatorID]; !seen {
			names[e.CreatorID] = ""
			ids = append(ids, e.CreatorID)
		}
	}
	if len(ids) > 0 {
		creators, err := s.Store.ListUsers(ctx, &store.FindUser{IDList: ids})
		if err != nil {
			return nil, status.Error(codes.Internal, "failed to resolve creators")
		}
		for _, creator := range creators {
			names[creator.ID] = BuildUserName(creator.Username)
		}
	}
	for _, e := range events {
		var starts []string
		if !r.Submissions {
			starts, err = schedule.Starts(e, f.Start, f.End)
			if err != nil {
				return nil, status.Error(codes.Internal, "invalid event time zone")
			}
			if len(starts) == 0 {
				continue
			}
		}
		event := scheduleMessage(e, names[e.CreatorID])
		event.OccurrenceStarts = starts
		event.ReminderMinutes = e.ReminderMinutes
		out.Events = append(out.Events, event)
	}
	return out, nil
}

// UpdateScheduleEvent reviews submissions or changes an entire published series.
func (s *APIService) UpdateScheduleEvent(ctx context.Context, r *apipb.UpdateScheduleEventRequest) (*apipb.ScheduleEvent, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	if err := requireSpaceAdministrator(m); err != nil {
		return nil, err
	}
	if r.Uid == "" || r.Version < 1 {
		return nil, status.Error(codes.InvalidArgument, "uid and version required")
	}
	events, err := s.Store.ListScheduleEvents(ctx, store.FindScheduleEvents{SpaceID: m.SpaceID, ViewerID: u.ID, UID: r.Uid})
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to load event")
	}
	if len(events) != 1 {
		return nil, status.Error(codes.NotFound, "event not found")
	}
	e := events[0]
	if e.Version != r.Version {
		return nil, status.Error(codes.Aborted, "event changed")
	}
	switch {
	case e.State == "PENDING" && r.Action == "APPROVE":
		e.State = "PUBLISHED"
		e.Artists = schedule.Artists(e.Description)
	case e.State == "PENDING" && r.Action == "REJECT":
		e.ReviewNote = strings.TrimSpace(r.ReviewNote)
		if e.ReviewNote == "" || utf8.RuneCountInString(e.ReviewNote) > 500 {
			return nil, status.Error(codes.InvalidArgument, "provide a review note of up to 500 characters")
		}
		e.State = "REJECTED"
	case e.State == "PUBLISHED" && r.Action == "EDIT":
		if err := setScheduleDraft(e, r.Event); err != nil {
			return nil, err
		}
	case e.State == "PUBLISHED" && r.Action == "CANCEL":
		e.State = "CANCELLED"
	default:
		return nil, status.Error(codes.FailedPrecondition, "invalid schedule transition")
	}
	creator, err := s.Store.GetUser(ctx, &store.FindUser{ID: &e.CreatorID})
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to resolve creator")
	}
	name := ""
	if creator != nil {
		name = BuildUserName(creator.Username)
	}
	ok, err := s.Store.UpdateScheduleEvent(ctx, e, u.ID)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to update event")
	}
	if !ok {
		return nil, status.Error(codes.Aborted, "event or membership changed")
	}
	e.Version++
	return scheduleMessage(e, name), nil
}
