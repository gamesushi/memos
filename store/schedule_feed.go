package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// ScheduleFeed stores one Space's authorization and its last known-good source snapshot.
type ScheduleFeed struct {
	SpaceID, AdminID, Revision int32
	Source, Status, Snapshot   string
	Enabled                    bool
	Checked, Synced, Next      int64
}

const feedQuery = `SELECT f.space_id,f.source,f.admin_id,f.revision,f.enabled,f.checked_ts,f.synced_ts,f.next_ts,f.status,f.snapshot,
 EXISTS (SELECT 1 FROM space_member m WHERE m.space_id=f.space_id AND m.user_id=f.admin_id AND m.role='ADMIN' AND m.status='ACTIVE') FROM schedule_feed f `

// ScheduleFeeds reads a Space's settings, or all due jobs when spaceID is zero.
func (s *Store) ScheduleFeeds(ctx context.Context, spaceID int32, now int64) ([]ScheduleFeed, error) {
	q := feedQuery + " WHERE f.space_id=?"
	var arg any = spaceID
	if spaceID == 0 {
		q = feedQuery + " WHERE f.enabled=1 AND f.next_ts<=? ORDER BY f.next_ts,f.space_id LIMIT 100"
		arg = now
	}
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), arg)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var feeds []ScheduleFeed
	for rows.Next() {
		var f ScheduleFeed
		var authorized bool
		if err := rows.Scan(&f.SpaceID, &f.Source, &f.AdminID, &f.Revision, &f.Enabled, &f.Checked, &f.Synced, &f.Next, &f.Status, &f.Snapshot, &authorized); err != nil {
			return nil, err
		}
		if f.Enabled && !authorized {
			f.Enabled = false
			f.Status = "REAUTHORIZE"
		}
		feeds = append(feeds, f)
	}
	return feeds, rows.Err()
}

const feedAdmin = "SELECT 1 FROM space_member WHERE space_id=? AND user_id=? AND role='ADMIN' AND status='ACTIVE'"

// ConfigureScheduleFeed keeps the previous mapping when an administrator pauses a source.
func (s *Store) ConfigureScheduleFeed(ctx context.Context, spaceID, adminID int32, source string, enabled bool) error {
	return s.runSerializable(ctx, func(tx *sql.Tx) error {
		var one int
		if err := tx.QueryRowContext(ctx, s.scheduleSQL(feedAdmin), spaceID, adminID).Scan(&one); err != nil {
			return err
		}
		var previous int32
		var active bool
		err := tx.QueryRowContext(ctx, s.scheduleSQL("SELECT admin_id,enabled FROM schedule_feed WHERE space_id=? AND source=?"), spaceID, source).Scan(&previous, &active)
		missing := errors.Is(err, sql.ErrNoRows)
		if err != nil && !missing {
			return err
		}
		if enabled && !active && strings.HasPrefix(source, "eventernote:") {
			var total int
			if err := tx.QueryRowContext(ctx, s.scheduleSQL("SELECT COUNT(*) FROM schedule_feed WHERE space_id=? AND enabled=1 AND source LIKE 'eventernote:%'"), spaceID).Scan(&total); err != nil {
				return err
			}
			if total >= 24 {
				return errors.New("artist subscription limit reached")
			}
		}
		if missing {
			if !enabled {
				return nil
			}
			_, err = tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_feed(space_id,source,admin_id,enabled,revision,checked_ts,synced_ts,next_ts,status,snapshot) VALUES(?,?,?,1,1,0,0,0,'QUEUED','[]')"), spaceID, source, adminID)
			return err
		}
		if active == enabled && previous == adminID {
			return nil
		}
		flag, status := 0, "PAUSED"
		if enabled {
			flag, status = 1, "QUEUED"
		}
		_, err = tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_feed SET admin_id=?,enabled=?,status=?,next_ts=0,revision=revision+1 WHERE space_id=? AND source=?"), adminID, flag, status, spaceID, source)
		return err
	})
}

// ApplyScheduleFeed commits event changes, their reminders and the source cursor together.
// Concurrent workers, a paused feed, or a human edit invalidate the older result.
func (s *Store) ApplyScheduleFeed(ctx context.Context, f ScheduleFeed, changes []*ScheduleEvent) error {
	return s.runSerializable(ctx, func(tx *sql.Tx) error {
		enabled := 0
		if f.Enabled {
			var one int
			if err := tx.QueryRowContext(ctx, s.scheduleSQL(feedAdmin), f.SpaceID, f.AdminID).Scan(&one); err != nil {
				return err
			}
			enabled = 1
		} else if len(changes) != 0 {
			return errors.New("inactive schedule source")
		}
		r, err := tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_feed SET enabled=?,revision=revision+1,checked_ts=?,synced_ts=?,next_ts=?,status=?,snapshot=? WHERE space_id=? AND source=? AND revision=? AND enabled=1"), enabled, f.Checked, f.Synced, f.Next, f.Status, f.Snapshot, f.SpaceID, f.Source, f.Revision)
		if err != nil {
			return err
		}
		if n, err := r.RowsAffected(); err != nil || n == 0 {
			return err
		}
		for _, e := range changes {
			if e.SpaceID != f.SpaceID {
				return errors.New("wrong event space")
			}
			if e.Version == 0 {
				q := "INSERT INTO schedule_event (" + scheduleColumns + ") VALUES(?,?,?,?,?,?,?,?,?,?,?,'PUBLISHED',1,'')"
				_, err = tx.ExecContext(ctx, s.scheduleSQL(q), e.UID, e.SpaceID, f.AdminID, e.Title, e.Description, e.Location, e.Start, e.End, e.LastEnd, e.TimeZone, e.WeeklyCount)
				if err != nil {
					return err
				}
				published := *e
				published.Version = 1
				if err = s.notifyFollowers(ctx, tx, &published, f.Checked); err != nil {
					return err
				}
				continue
			}
			r, err = tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_event SET title=?,description=?,location=?,start_ts=?,end_ts=?,last_end_ts=?,time_zone=?,version=version+1,state=? WHERE uid=? AND space_id=? AND version=? AND state='PUBLISHED'"), e.Title, e.Description, e.Location, e.Start, e.End, e.LastEnd, e.TimeZone, e.State, e.UID, f.SpaceID, e.Version)
			if err != nil {
				return err
			}
			n, err := r.RowsAffected()
			if err != nil {
				return err
			}
			if n != 1 {
				return errors.New("event changed during sync")
			}
			updated := *e
			updated.Version++
			if err := s.reschedule(ctx, tx, &updated, f.Checked); err != nil {
				return err
			}
		}
		return nil
	})
}
