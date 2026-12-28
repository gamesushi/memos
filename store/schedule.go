package store

import (
	"context"
	"strconv"
	"strings"
	"time"
)

// ScheduleEvent represents a single event or a weekly series in one space.
type ScheduleEvent struct {
	UID, Title, Description, Location, TimeZone string
	SpaceID, CreatorID, Version, WeeklyCount    int32
	Start, End, LastEnd                         int64
	State, ReviewNote                           string
	ReminderMinutes                             int32
	// Artists is supplied only when a new event is published.
	Artists []string
}

// scheduleSQL adapts the positional parameters in the fixed queries below.
func (s *Store) scheduleSQL(query string) string {
	if s.profile.Driver != "postgres" {
		return query
	}
	for n := 1; strings.Contains(query, "?"); n++ {
		query = strings.Replace(query, "?", "$"+strconv.Itoa(n), 1)
	}
	return query
}

const scheduleColumns = "uid,space_id,creator_id,title,description,location,start_ts,end_ts,last_end_ts,time_zone,weekly_count,state,version,review_note"

// CreateScheduleEvent checks the actor's role in the same statement as the insert.
func (s *Store) CreateScheduleEvent(ctx context.Context, e *ScheduleEvent, role SpaceMemberRole) (bool, error) {
	q := "INSERT INTO schedule_event (" + scheduleColumns + ") SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM space_member WHERE space_id=? AND user_id=? AND status='ACTIVE' AND role=?"
	tx, err := s.driver.GetDB().BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()
	r, err := tx.ExecContext(ctx, s.scheduleSQL(q), e.UID, e.SpaceID, e.CreatorID, e.Title, e.Description, e.Location, e.Start, e.End, e.LastEnd, e.TimeZone, e.WeeklyCount, e.State, e.Version, e.ReviewNote, e.SpaceID, e.CreatorID, role)
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	if err != nil || n != 1 {
		return false, err
	}
	if e.State == "PUBLISHED" {
		if err := s.notifyFollowers(ctx, tx, e, time.Now().Unix()); err != nil {
			return false, err
		}
	}
	return true, tx.Commit()
}

// FindScheduleEvents restricts each query to one space and a member's visibility.
type FindScheduleEvents struct {
	SpaceID, ViewerID int32
	UID               string
	Submissions       bool
	Start, End        int64
}

// ListScheduleEvents returns candidate series overlapping the window or visible submissions.
func (s *Store) ListScheduleEvents(ctx context.Context, f FindScheduleEvents) ([]*ScheduleEvent, error) {
	q := "SELECT " + scheduleColumns + ", COALESCE((SELECT r.minutes FROM schedule_reminder r WHERE r.event_uid=schedule_event.uid AND r.user_id=?),0) FROM schedule_event WHERE space_id=? AND EXISTS (SELECT 1 FROM space_member m WHERE m.space_id=schedule_event.space_id AND m.user_id=? AND m.status='ACTIVE' AND m.role IN ('ADMIN','USER')"
	args := []any{f.ViewerID, f.SpaceID, f.ViewerID}
	switch {
	case f.UID != "":
		q += " AND m.role='ADMIN') AND uid=?"
		args = append(args, f.UID)
	case f.Submissions:
		q += " AND (m.role='ADMIN' OR creator_id=m.user_id)) AND state IN ('PENDING','REJECTED')"
	default:
		q += ") AND state='PUBLISHED' AND start_ts<? AND last_end_ts>?"
		args = append(args, f.End, f.Start)
	}
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q+" ORDER BY start_ts,uid"), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []*ScheduleEvent
	for rows.Next() {
		e := &ScheduleEvent{}
		if err := rows.Scan(&e.UID, &e.SpaceID, &e.CreatorID, &e.Title, &e.Description, &e.Location, &e.Start, &e.End, &e.LastEnd, &e.TimeZone, &e.WeeklyCount, &e.State, &e.Version, &e.ReviewNote, &e.ReminderMinutes); err != nil {
			return nil, err
		}
		list = append(list, e)
	}
	return list, rows.Err()
}

// UpdateScheduleEvent atomically requires a current administrator and matching version.
func (s *Store) UpdateScheduleEvent(ctx context.Context, e *ScheduleEvent, adminID int32) (bool, error) {
	q := "UPDATE schedule_event SET title=?,description=?,location=?,start_ts=?,end_ts=?,last_end_ts=?,time_zone=?,weekly_count=?,state=?,review_note=?,version=version+1 WHERE uid=? AND space_id=? AND version=? AND EXISTS (SELECT 1 FROM space_member m WHERE m.space_id=schedule_event.space_id AND m.user_id=? AND m.status='ACTIVE' AND m.role='ADMIN')"
	tx, err := s.driver.GetDB().BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()
	r, err := tx.ExecContext(ctx, s.scheduleSQL(q), e.Title, e.Description, e.Location, e.Start, e.End, e.LastEnd, e.TimeZone, e.WeeklyCount, e.State, e.ReviewNote, e.UID, e.SpaceID, e.Version, adminID)
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	if err != nil || n != 1 {
		return false, err
	}
	if e.State == "PUBLISHED" || e.State == "CANCELLED" {
		next := *e
		next.Version++
		if err := s.reschedule(ctx, tx, &next, time.Now().Unix()); err != nil {
			return false, err
		}
		if err := s.notifyFollowers(ctx, tx, &next, time.Now().Unix()); err != nil {
			return false, err
		}
	}
	return true, tx.Commit()
}
