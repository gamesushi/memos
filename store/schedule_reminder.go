package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// ScheduleNotice is a due inbox entry, resolved against current space membership.
type ScheduleNotice struct {
	ID                                          int64
	EventUID, SpaceUID, SpaceTitle, Title, Kind string
	Start, Due                                  int64
	Read                                        bool
}

// SetScheduleReminder serializes an opt-in with edits to the same series.
func (s *Store) SetScheduleReminder(ctx context.Context, spaceID, userID int32, uid string, version, minutes int32, now int64) (bool, error) {
	tx, err := s.driver.GetDB().BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()
	q := "SELECT e.start_ts,e.time_zone,e.weekly_count FROM schedule_event e JOIN space_member m ON m.space_id=e.space_id WHERE e.uid=? AND e.space_id=? AND e.version=? AND e.state='PUBLISHED' AND m.user_id=? AND m.status='ACTIVE' AND m.role IN ('USER','ADMIN')"
	if s.profile.Driver != "sqlite" {
		q += " FOR UPDATE"
	}
	e := &ScheduleEvent{UID: uid, SpaceID: spaceID, Version: version}
	err = tx.QueryRowContext(ctx, s.scheduleSQL(q), uid, spaceID, version, userID).Scan(&e.Start, &e.TimeZone, &e.WeeklyCount)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var previous int32
	err = tx.QueryRowContext(ctx, s.scheduleSQL("SELECT minutes FROM schedule_reminder WHERE event_uid=? AND user_id=?"), uid, userID).Scan(&previous)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	if previous == minutes {
		return true, tx.Commit()
	}
	if minutes == 0 {
		for _, query := range []string{"DELETE FROM schedule_notice WHERE event_uid=? AND user_id=?", "DELETE FROM schedule_reminder WHERE event_uid=? AND user_id=?"} {
			if _, err = tx.ExecContext(ctx, s.scheduleSQL(query), uid, userID); err != nil {
				return false, err
			}
		}
	} else {
		if errors.Is(err, sql.ErrNoRows) {
			_, err = tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_reminder(event_uid,user_id,space_id,minutes) VALUES(?,?,?,?)"), uid, userID, spaceID, minutes)
		} else {
			_, err = tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_reminder SET minutes=? WHERE event_uid=? AND user_id=?"), minutes, uid, userID)
		}
		if err != nil {
			return false, err
		}
		if _, err = tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_notice WHERE event_uid=? AND user_id=? AND kind='REMINDER' AND due_ts>?"), uid, userID, now); err != nil {
			return false, err
		}
		if err = s.queueOccurrences(ctx, tx, e, userID, now); err != nil {
			return false, err
		}
	}
	return true, tx.Commit()
}

// A change supersedes all outstanding alerts, including a previous change notice.
func (s *Store) reschedule(ctx context.Context, tx *sql.Tx, e *ScheduleEvent, now int64) error {
	if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_notice WHERE event_uid=?"), e.UID); err != nil {
		return err
	}
	// A zero-minute row only anchors a new-artist announcement. It is not an opt-in to event reminders.
	if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_reminder WHERE event_uid=? AND minutes=0"), e.UID); err != nil {
		return err
	}
	kind := "CHANGED"
	if e.State == "CANCELLED" {
		kind = "CANCELLED"
	}
	q := "INSERT INTO schedule_notice(event_uid,user_id,version,kind,start_ts,due_ts,push_after) SELECT event_uid,user_id,?,?,?,?,? FROM schedule_reminder WHERE event_uid=?"
	if _, err := tx.ExecContext(ctx, s.scheduleSQL(q), e.Version, kind, e.Start, now, now, e.UID); err != nil {
		return err
	}
	if e.State == "CANCELLED" {
		return nil
	}
	return s.queueOccurrences(ctx, tx, e, 0, now)
}

// One insert per occurrence fans out to subscribers. A due row doubles as the
// inbox entry, so delivery needs no timer in the browser or process-local queue.
func (s *Store) queueOccurrences(ctx context.Context, tx *sql.Tx, e *ScheduleEvent, userID int32, now int64) error {
	zone, err := time.LoadLocation(e.TimeZone)
	if err != nil {
		return err
	}
	first := time.Unix(e.Start, 0).In(zone)
	q := "INSERT INTO schedule_notice(event_uid,user_id,version,kind,start_ts,due_ts,push_after) SELECT event_uid,user_id,?,'REMINDER',?,CAST(? AS BIGINT)-minutes*60,CAST(? AS BIGINT)-minutes*60 FROM schedule_reminder WHERE event_uid=? AND minutes*60<=CAST(? AS BIGINT)"
	if s.profile.Driver == "mysql" {
		q = "INSERT INTO schedule_notice(event_uid,user_id,version,kind,start_ts,due_ts,push_after) SELECT event_uid,user_id,?,'REMINDER',?,?-minutes*60,?-minutes*60 FROM schedule_reminder WHERE event_uid=? AND minutes*60<=?"
	}
	if userID != 0 {
		// Changing the lead time must not redeliver an occurrence already in the inbox.
		q += " AND user_id=?"
		if s.profile.Driver == "mysql" {
			q += " ON DUPLICATE KEY UPDATE id=id"
		} else {
			q += " ON CONFLICT (event_uid,user_id,version,kind,start_ts) DO NOTHING"
		}
	}
	for i := 0; i < int(e.WeeklyCount); i++ {
		start := first.AddDate(0, 0, 7*i).Unix()
		if start <= now {
			continue
		}
		args := []any{e.Version, start, start, start, e.UID, start - now}
		if userID != 0 {
			args = append(args, userID)
		}
		if _, err := tx.ExecContext(ctx, s.scheduleSQL(q), args...); err != nil {
			return err
		}
	}
	return nil
}

const noticeJoins = " FROM schedule_notice n JOIN schedule_event e ON e.uid=n.event_uid AND e.version=n.version JOIN space_member m ON m.space_id=e.space_id AND m.user_id=n.user_id AND m.status='ACTIVE' AND m.role IN ('ADMIN','USER') JOIN schedule_reminder r ON r.user_id=n.user_id AND r.event_uid=n.event_uid "

// ListScheduleNotices never exposes future reminders or a former member's data.
func (s *Store) ListScheduleNotices(ctx context.Context, userID int32, now int64) ([]ScheduleNotice, error) {
	q := "SELECT n.id,e.uid,sp.uid,e.title,n.kind,n.start_ts,n.due_ts,n.is_read,sp.title" + noticeJoins + "JOIN space sp ON sp.id=e.space_id WHERE n.user_id=? AND n.due_ts<=? ORDER BY n.due_ts DESC,n.id DESC"
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), userID, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var results []ScheduleNotice
	for rows.Next() {
		var n ScheduleNotice
		if err = rows.Scan(&n.ID, &n.EventUID, &n.SpaceUID, &n.Title, &n.Kind, &n.Start, &n.Due, &n.Read, &n.SpaceTitle); err != nil {
			return nil, err
		}
		results = append(results, n)
	}
	return results, rows.Err()
}

// ReadScheduleNotices marks only delivered notices belonging to this user.
func (s *Store) ReadScheduleNotices(ctx context.Context, userID int32, ids []int64, now int64) error {
 return s.ReadInboxNotices(ctx,userID,ids,nil,now)
}

// ReadInboxNotices saves schedule and social read state together.
func(s *Store) ReadInboxNotices(ctx context.Context,userID int32,ids []int64,receipts []FanActivityReceipt,now int64)error{
 tx,err:=s.driver.GetDB().BeginTx(ctx,nil)
 if err!=nil{return err}
 defer func(){_=tx.Rollback()}()
 if err:=s.markFanActivity(ctx,tx,userID,receipts,now);err!=nil{return err}
 for _,id:=range ids{
		if _, err = tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_notice SET is_read=1,push_after=0 WHERE id=? AND user_id=? AND due_ts<=?"), id, userID, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}
