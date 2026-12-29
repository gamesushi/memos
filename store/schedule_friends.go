package store

import (
	"context"
	"database/sql"
	"time"
)

// SharedConcert is a finished show that both members marked as attended.
type SharedConcert struct {
	Title string
	Start int64
}

// Revoking permission, withdrawing a card or removing its last artist permanently
// clears incoming subscriptions. Publishing another card does not restore them.
func (s *Store) dropFanFollowers(ctx context.Context, tx *sql.Tx, spaceID, userID int32) error {
	_, err := tx.ExecContext(ctx, s.scheduleSQL(`DELETE FROM schedule_fan_following WHERE space_id=? AND target_id=?
 AND NOT EXISTS (SELECT 1 FROM schedule_fan_card WHERE space_id=? AND user_id=? AND allow_follow=1)`), spaceID, userID, spaceID, userID)
	return err
}

// SetFanFollowing stores a private, one-way subscription within the current group.
func (s *Store) SetFanFollowing(ctx context.Context, spaceID, viewerID int32, username string, follow bool) error {
	q := `SELECT u.id FROM ` + s.fanUserTable() + ` u
 JOIN space_member t ON t.user_id=u.id AND t.space_id=? AND t.status='ACTIVE' AND t.role IN ('ADMIN','USER')
 JOIN space_member v ON v.space_id=t.space_id AND v.user_id=? AND v.status='ACTIVE' AND v.role IN ('ADMIN','USER')
 WHERE u.username=? AND u.row_status='NORMAL' AND u.id<>v.user_id`
	if follow {
		q += ` AND EXISTS (SELECT 1 FROM schedule_fan_card c JOIN schedule_follow f
 ON f.space_id=c.space_id AND f.user_id=c.user_id AND f.artist=c.artist
 WHERE c.space_id=t.space_id AND c.user_id=t.user_id AND c.allow_follow=1)`
	}
	return s.runSerializable(ctx, func(tx *sql.Tx) error {
		var target int32
		if err := tx.QueryRowContext(ctx, s.scheduleSQL(q), spaceID, viewerID, username).Scan(&target); err != nil {
			return err
		}
		stmt := "DELETE FROM schedule_fan_following WHERE space_id=? AND user_id=? AND target_id=?"
		if follow {
			stmt = "INSERT INTO schedule_fan_following(space_id,user_id,target_id) VALUES(?,?,?)"
			if s.profile.Driver == "mysql" {
				stmt += " ON DUPLICATE KEY UPDATE target_id=schedule_fan_following.target_id"
			} else {
				stmt += " ON CONFLICT DO NOTHING"
			}
		}
		_, err := tx.ExecContext(ctx, s.scheduleSQL(stmt), spaceID, viewerID, target)
		return err
	})
}

// Only the peer's DETAILS permission authorizes sharing titles or even an overlap
// count. Never infer an individual occurrence from a weekly series attendance.
func (s *Store) attachSharedConcerts(ctx context.Context, tx *sql.Tx, spaceID, viewerID int32, cards []FanCard) error {
	byName := make(map[string]*FanCard, len(cards))
	for i := range cards {
		byName[cards[i].Username] = &cards[i]
	}
	q := `SELECT username,title,start_ts,total FROM (
 SELECT u.username,e.title,e.start_ts,COUNT(*) OVER (PARTITION BY a.user_id) AS total,
 ROW_NUMBER() OVER (PARTITION BY a.user_id ORDER BY e.start_ts DESC,e.uid) AS pos
 FROM schedule_attendance mine
 JOIN schedule_event e ON e.uid=mine.event_uid AND e.space_id=mine.space_id
 JOIN schedule_attendance a ON a.space_id=e.space_id AND a.event_uid=e.uid AND a.choice='ATTENDED' AND a.user_id<>mine.user_id
 JOIN schedule_profile_sharing p ON p.space_id=a.space_id AND p.user_id=a.user_id AND p.visibility='DETAILS'
 JOIN ` + s.fanUserTable() + ` u ON u.id=a.user_id AND u.row_status='NORMAL'
 WHERE mine.space_id=? AND mine.user_id=? AND mine.choice='ATTENDED'
 AND e.state='PUBLISHED' AND e.weekly_count=1 AND e.end_ts<=?
 AND (e.description LIKE '[Fan event: concert]%' OR e.description LIKE '[Fan event: convention]%')
 AND EXISTS (SELECT 1 FROM schedule_fan_card c WHERE c.space_id=a.space_id AND c.user_id=a.user_id)
 ) matches_by_user WHERE pos<=3 ORDER BY username,pos`
	rows, err := tx.QueryContext(ctx, s.scheduleSQL(q), spaceID, viewerID, time.Now().Unix())
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var username string
		var c SharedConcert
		var total int32
		if err := rows.Scan(&username, &c.Title, &c.Start, &total); err != nil {
			return err
		}
		if card := byName[username]; card != nil {
			card.ConcertCount = total
			card.Concerts = append(card.Concerts, c)
		}
	}
	return rows.Err()
}
