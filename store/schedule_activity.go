package store

import (
	"context"
	"database/sql"
)

// FanActivitySource contains the public portion of a currently accessible group post.
// Meeting points deliberately stay outside the inbox query.
type FanActivitySource struct {
	SpaceID, MemoID, ApplicantID                                     int32
	SpaceUID, SpaceTitle, MemoUID, Header, Host, Applicant, Decision string
	Created, Meeting, ChangedNS                                      int64
	Hosting                                                          bool
}

// FanActivityReceipt records a delivery seen by one member, independently of other members.
type FanActivityReceipt struct {
	SpaceID int32
	ID      string
	Expires int64
}

// FanActivitySources selects current applications and recent group photo posts without
// materializing an inbox row per member. A withdrawal or a membership loss takes effect on read.
func (s *Store) FanActivitySources(ctx context.Context, viewer int32, since, now int64) ([]FanActivitySource, map[string]bool, error) {
	created, bounds := "p.created_ts", "? AND ?"
	// Keep the indexed range on the native TIMESTAMP for MySQL and MariaDB.
	if s.profile.Driver == "mysql" {
		created = "UNIX_TIMESTAMP(p.created_ts)"
		bounds = "FROM_UNIXTIME(?) AND FROM_UNIXTIME(?)"
	}
	post := `SELECT p.space_id,p.id,sp.uid,sp.title,p.uid,SUBSTR(p.content,1,1024),` + created + `,h.username`
	active := ` JOIN space sp ON sp.id=p.space_id
 JOIN space_member v ON v.space_id=p.space_id AND v.user_id=? AND v.status='ACTIVE' AND v.role IN ('ADMIN','USER')
 JOIN space_member owner_member ON owner_member.space_id=p.space_id AND owner_member.user_id=p.creator_id AND owner_member.status='ACTIVE'
 JOIN ` + s.fanUserTable() + ` h ON h.id=p.creator_id AND h.row_status='NORMAL'`
	const visible = ` WHERE p.visibility='SPACE' AND p.row_status='NORMAL'`
	q := post + `,f.meeting_ts,a.changed_ns,a.user_id,u.username,a.decision,f.user_id
 FROM schedule_application a JOIN schedule_meetup f ON f.uid=a.meetup_uid AND f.space_id=a.space_id
 JOIN memo p ON p.uid=f.uid AND p.space_id=f.space_id AND p.creator_id=f.user_id` + active + `
 JOIN space_member applicant ON applicant.space_id=f.space_id AND applicant.user_id=a.user_id AND applicant.status='ACTIVE'
 JOIN ` + s.fanUserTable() + ` u ON u.id=a.user_id AND u.row_status='NORMAL'` + visible + `
 AND f.meeting_ts>=? AND ((a.user_id=? AND a.decision IN ('APPROVED','DECLINED'))
 OR (f.user_id=? AND f.meeting_ts>? AND a.decision IN ('PENDING','APPROVED')))`
	db := s.driver.GetDB()
	rows, err := db.QueryContext(ctx, s.scheduleSQL(q), viewer, since, viewer, viewer, now)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var result []FanActivitySource
	for rows.Next() {
		var a FanActivitySource
		var hostID int32
		if err := rows.Scan(&a.SpaceID, &a.MemoID, &a.SpaceUID, &a.SpaceTitle, &a.MemoUID, &a.Header, &a.Created, &a.Host, &a.Meeting, &a.ChangedNS, &a.ApplicantID, &a.Applicant, &a.Decision, &hostID); err != nil {
			return nil, nil, err
		}
		a.Hosting = hostID == viewer
		result = append(result, a)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	// Check both the structured header and an actual image. Ordinary image posts and
	// replies do not become album notifications.
	q = post + ` FROM memo p` + active + visible + `
 AND p.creator_id<>? AND p.created_ts BETWEEN ` + bounds + `
 AND (p.content LIKE '#event/%' OR p.content LIKE '#catalog/%')
 AND (p.content LIKE ? OR p.content LIKE ? OR p.content LIKE ?)
 AND EXISTS (SELECT 1 FROM attachment t WHERE t.memo_id=p.id AND t.type LIKE 'image/%')
 AND NOT EXISTS (SELECT 1 FROM memo_relation r WHERE r.memo_id=p.id AND r.type='COMMENT')
 ORDER BY p.created_ts DESC,p.id DESC LIMIT 100`
	rows, err = db.QueryContext(ctx, s.scheduleSQL(q), viewer, viewer, since, now, "%\n\n#推し友/思い出写真%", "%\n\n#同好/返图%", "%\n\n#Fans/Photos%")
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var a FanActivitySource
		if err := rows.Scan(&a.SpaceID, &a.MemoID, &a.SpaceUID, &a.SpaceTitle, &a.MemoUID, &a.Header, &a.Created, &a.Host); err != nil {
			return nil, nil, err
		}
		result = append(result, a)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	if len(result) == 0 {
		return nil, nil, nil
	}
	rows, err = db.QueryContext(ctx, s.scheduleSQL("SELECT activity_id FROM schedule_activity_read WHERE user_id=? AND expires_ts>=?"), viewer, now)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	seen := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, nil, err
		}
		seen[id] = true
	}
	return result, seen, rows.Err()
}

func (s *Store) markFanActivity(ctx context.Context, tx *sql.Tx, userID int32, receipts []FanActivityReceipt, now int64) error {
	if len(receipts) == 0 {
		return nil
	}
	if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_activity_read WHERE user_id=? AND expires_ts<?"), userID, now); err != nil {
		return err
	}
	q := `INSERT INTO schedule_activity_read(space_id,user_id,activity_id,expires_ts)
 SELECT space_id,user_id,?,? FROM space_member WHERE user_id=? AND space_id=? AND status='ACTIVE'`
	if s.profile.Driver == "mysql" {
		q += " ON DUPLICATE KEY UPDATE expires_ts=schedule_activity_read.expires_ts"
	} else {
		q += " ON CONFLICT DO NOTHING"
	}
	for _, r := range receipts {
		if _, err := tx.ExecContext(ctx, s.scheduleSQL(q), r.ID, r.Expires, userID, r.SpaceID); err != nil {
			return err
		}
	}
	return nil
}
