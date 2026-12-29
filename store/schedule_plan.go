package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// FanPlans contains only the requesting member's private choices in one Space.
type FanPlans struct {
	Artists    []string
	Attendance map[string]string
}

// GetFanPlans omits cancelled events and never reads another member's choices.
func (s *Store) GetFanPlans(ctx context.Context, spaceID, userID int32) (*FanPlans, error) {
	q := `SELECT f.artist, '' FROM schedule_follow f
 JOIN space_member m ON m.space_id=f.space_id AND m.user_id=f.user_id
 WHERE m.space_id=? AND m.user_id=? AND m.status='ACTIVE'
 UNION ALL
 SELECT a.event_uid,a.choice FROM schedule_attendance a
 JOIN space_member m ON m.space_id=a.space_id AND m.user_id=a.user_id
 JOIN schedule_event e ON e.uid=a.event_uid AND e.space_id=a.space_id
 WHERE m.space_id=? AND m.user_id=? AND m.status='ACTIVE' AND e.state='PUBLISHED'
 ORDER BY 1`
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), spaceID, userID, spaceID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	plans := &FanPlans{Attendance: map[string]string{}}
	for rows.Next() {
		var target, choice string
		if err := rows.Scan(&target, &choice); err != nil {
			return nil, err
		}
		if choice == "" {
			plans.Artists = append(plans.Artists, target)
		} else {
			plans.Attendance[target] = choice
		}
	}
	return plans, rows.Err()
}

// SetFanPlan serializes a private choice with membership and publication changes.
func (s *Store) SetFanPlan(ctx context.Context, spaceID, userID int32, artist, uid, choice string) (bool, error) {
	var ok bool
	err := s.runSerializable(ctx, func(tx *sql.Tx) error {
		ok = false
		check := "SELECT 1 FROM space_member WHERE space_id=? AND user_id=? AND status='ACTIVE'"
		args := []any{spaceID, userID}
		if uid != "" {
			check += " AND EXISTS (SELECT 1 FROM schedule_event WHERE space_id=? AND uid=? AND state='PUBLISHED'"
			args = append(args, spaceID, uid)
			if choice == "ATTENDED" {
				check += " AND end_ts<=?"
				args = append(args, time.Now().Unix())
			}
			check += ")"
		}
		var one int
		err := tx.QueryRowContext(ctx, s.scheduleSQL(check), args...).Scan(&one)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		remove := "DELETE FROM schedule_follow WHERE space_id=? AND user_id=? AND artist=?"
		insert := "INSERT INTO schedule_follow(space_id,user_id,artist) VALUES(?,?,?)"
		args = []any{spaceID, userID, artist}
		if uid != "" {
			remove = "DELETE FROM schedule_attendance WHERE space_id=? AND user_id=? AND event_uid=?"
			insert = "INSERT INTO schedule_attendance(space_id,user_id,event_uid,choice) VALUES(?,?,?,?)"
			args = []any{spaceID, userID, uid, choice}
		}
		if uid == "" && choice == "" {
			if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_fan_card WHERE space_id=? AND user_id=? AND artist=?"), args...); err != nil {
				return err
			}
			if err := s.dropFanFollowers(ctx, tx, spaceID, userID); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, s.scheduleSQL(remove), args[:3]...); err != nil {
			return err
		}
		if choice != "" {
			if _, err := tx.ExecContext(ctx, s.scheduleSQL(insert), args...); err != nil {
				return err
			}
		}
		ok = true
		return nil
	})
	return ok, err
}
