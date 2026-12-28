package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
)

// ScheduleDevice contains private delivery credentials for one account's browser.
type ScheduleDevice struct {
	Endpoint, Auth, P256dh string
}

// SetScheduleDevice replaces the user's previous device, or disables push.
func (s *Store) SetScheduleDevice(ctx context.Context, userID int32, d *ScheduleDevice, now int64) error {
	tx, err := s.driver.GetDB().BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err = tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_push WHERE user_id=?"), userID); err != nil {
		return err
	}
	if d != nil {
		digest := sha256.Sum256([]byte(d.Endpoint))
		hash := hex.EncodeToString(digest[:])
		// Shared browsers get alerts for only the most recently opted-in account.
		if _, err = tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_push WHERE endpoint_hash=? AND auth_secret=? AND p256dh=?"), hash, d.Auth, d.P256dh); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_push(user_id,endpoint,endpoint_hash,auth_secret,p256dh,enabled_ts) VALUES (?,?,?,?,?,?)"), userID, d.Endpoint, hash, d.Auth, d.P256dh, now)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

// HasScheduleDevice reports opt-in without exposing browser credentials.
func (s *Store) HasScheduleDevice(ctx context.Context, userID int32) (bool, error) {
	var one int
	err := s.driver.GetDB().QueryRowContext(ctx, s.scheduleSQL("SELECT 1 FROM schedule_push WHERE user_id=?"), userID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// ScheduleDelivery is a short-lived claim on one due notice.
type ScheduleDelivery struct {
	ScheduleDevice
	ID       int64
	UserID   int32
	Attempts int
}

// DueSchedulePushes returns a bounded batch of eligible IDs, never credentials.
func (s *Store) DueSchedulePushes(ctx context.Context, now int64) ([]int64, error) {
	q := "SELECT n.id" + s.pushJoins() + "WHERE n.push_after>0 AND n.push_after<=? AND n.due_ts>? AND n.attempts<4 ORDER BY n.push_after,n.id LIMIT 100"
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), now, now-86400)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Store) pushJoins() string {
	userTable := "user"
	if s.profile.Driver == "postgres" {
		userTable = `"user"`
	}
	return noticeJoins + "JOIN schedule_push p ON p.user_id=n.user_id AND p.enabled_ts<=n.due_ts JOIN " + userTable + " u ON u.id=n.user_id AND u.row_status='NORMAL' "
}

// ClaimSchedulePush rechecks access after claiming and allows retry after a crash.
func (s *Store) ClaimSchedulePush(ctx context.Context, id, now int64) (*ScheduleDelivery, error) {
	q := "UPDATE schedule_notice SET attempts=attempts+1,push_after=? WHERE id=? AND push_after>0 AND push_after<=? AND is_read=0 AND attempts<4"
	res, err := s.driver.GetDB().ExecContext(ctx, s.scheduleSQL(q), now+120, id, now)
	if err != nil {
		return nil, err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return nil, err
	}
	d := &ScheduleDelivery{ID: id}
	q = "SELECT n.user_id,n.attempts,p.endpoint,p.auth_secret,p.p256dh" + s.pushJoins() + "WHERE n.id=? AND n.is_read=0 AND (n.kind NOT IN ('REMINDER','NEW') OR n.start_ts>?)"
	err = s.driver.GetDB().QueryRowContext(ctx, s.scheduleSQL(q), id, now).Scan(&d.UserID, &d.Attempts, &d.Endpoint, &d.Auth, &d.P256dh)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return d, nil
}

// FinishSchedulePush records success, permanent failure or a retry timestamp.
func (s *Store) FinishSchedulePush(ctx context.Context, d *ScheduleDelivery, retryAt int64, expired bool) error {
	if expired {
		if _, err := s.driver.GetDB().ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_push WHERE user_id=? AND endpoint=?"), d.UserID, d.Endpoint); err != nil {
			return err
		}
	}
	_, err := s.driver.GetDB().ExecContext(ctx, s.scheduleSQL("UPDATE schedule_notice SET push_after=? WHERE id=? AND attempts=? AND is_read=0"), retryAt, d.ID, d.Attempts)
	return err
}
