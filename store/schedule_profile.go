package store

import (
	"context"
	"database/sql"
	"errors"
)

// SetFanProfileSharing stores an opt-in on the active membership. Absence means private.
func (s *Store) SetFanProfileSharing(ctx context.Context, spaceID, userID int32, visibility string) (bool, error) {
	ok := false
	err := s.runSerializable(ctx, func(tx *sql.Tx) error {
		ok = false
		var one int
		err := tx.QueryRowContext(ctx, s.scheduleSQL("SELECT 1 FROM space_member WHERE space_id=? AND user_id=? AND status='ACTIVE' AND role IN ('ADMIN','USER')"), spaceID, userID).Scan(&one)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_profile_sharing WHERE space_id=? AND user_id=?"), spaceID, userID); err != nil {
			return err
		}
		if visibility != "PRIVATE" {
			if _, err := tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_profile_sharing(space_id,user_id,visibility) VALUES(?,?,?)"), spaceID, userID, visibility); err != nil {
				return err
			}
		}
		ok = true
		return nil
	})
	return ok, err
}

// FanProfileData contains only a space member's explicit attendance for a permitted viewer.
type FanProfileData struct {
	Visibility string
	Events     []ScheduleEvent
}

// ReadFanProfile checks the viewer, owner and opt-in in the same statement as the
// attendance read. Even space administrators need the owner's consent.
func (s *Store) ReadFanProfile(ctx context.Context, spaceID, viewerID, ownerID int32, now int64) (*FanProfileData, error) {
	const q = `SELECT COALESCE(p.visibility,'PRIVATE'),COALESCE(e.uid,''),COALESCE(e.title,''),COALESCE(e.description,''),COALESCE(e.location,''),COALESCE(e.start_ts,0),COALESCE(e.time_zone,''),COALESCE(e.weekly_count,0)
 FROM space_member m
 JOIN space_member v ON v.space_id=m.space_id AND v.user_id=? AND v.status='ACTIVE' AND v.role IN ('ADMIN','USER')
 LEFT JOIN schedule_profile_sharing p ON p.space_id=m.space_id AND p.user_id=m.user_id
 LEFT JOIN schedule_attendance a ON a.space_id=m.space_id AND a.user_id=m.user_id AND a.choice='ATTENDED'
 LEFT JOIN schedule_event e ON e.space_id=m.space_id AND e.uid=a.event_uid AND e.state='PUBLISHED' AND e.end_ts<=?
 WHERE m.space_id=? AND m.user_id=? AND m.status='ACTIVE' AND m.role IN ('ADMIN','USER')
 AND (m.user_id=v.user_id OR p.visibility IN ('SUMMARY','DETAILS'))
 ORDER BY e.start_ts DESC,e.uid`
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), viewerID, now, spaceID, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var data *FanProfileData
	for rows.Next() {
		if data == nil {
			data = &FanProfileData{}
		}
		var event ScheduleEvent
		if err := rows.Scan(&data.Visibility, &event.UID, &event.Title, &event.Description, &event.Location, &event.Start, &event.TimeZone, &event.WeeklyCount); err != nil {
			return nil, err
		}
		if event.UID != "" {
			data.Events = append(data.Events, event)
		}
	}
	return data, rows.Err()
}

// SharedFanProfiles lists consenting peers without any private plan or contact data.
func (s *Store) SharedFanProfiles(ctx context.Context, spaceID, viewerID int32) ([]User, error) {
	table := "user"
	if s.profile.Driver == "postgres" {
		table = `"user"`
	}
	q := `SELECT u.username,u.nickname FROM schedule_profile_sharing p
 JOIN space_member m ON m.space_id=p.space_id AND m.user_id=p.user_id AND m.status='ACTIVE' AND m.role IN ('ADMIN','USER')
 JOIN space_member v ON v.space_id=p.space_id AND v.user_id=? AND v.status='ACTIVE' AND v.role IN ('ADMIN','USER')
 JOIN ` + table + ` u ON u.id=m.user_id AND u.row_status='NORMAL'
 WHERE p.space_id=? AND m.user_id<>v.user_id AND p.visibility IN ('SUMMARY','DETAILS') ORDER BY u.username`
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), viewerID, spaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.Username, &u.Nickname); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}
