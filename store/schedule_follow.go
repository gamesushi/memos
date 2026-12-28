package store

import (
	"context"
	"database/sql"
	"strings"

	"golang.org/x/text/unicode/norm"
)

func artistKey(name string) string {
	key := strings.ToLower(strings.Join(strings.Fields(norm.NFKC.String(name)), " "))
	switch key {
	case "水树奈奈", "水樹奈奈", "nana mizuki", "mizuki nana":
		return "水樹奈々"
	default:
		return key
	}
}

// The notice FK also requires an event/user record. Zero marks an announcement
// without a timed reminder. One user may follow multiple people on the same bill.
func (s *Store) notifyFollowers(ctx context.Context, tx *sql.Tx, e *ScheduleEvent, now int64) error {
	if len(e.Artists) == 0 || e.Start <= now {
		return nil
	}
	names := make(map[string]bool)
	for _, name := range e.Artists {
		names[artistKey(name)] = true
	}
	q := "SELECT f.user_id,f.artist FROM schedule_follow f JOIN space_member m ON m.user_id=f.user_id AND m.space_id=f.space_id WHERE f.space_id=? AND m.status='ACTIVE' ORDER BY f.user_id"
	rows, err := tx.QueryContext(ctx, s.scheduleSQL(q), e.SpaceID)
	if err != nil {
		return err
	}
	defer rows.Close()
	var ids []int32
	for rows.Next() {
		var id int32
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			return err
		}
		if names[artistKey(name)] && (len(ids) == 0 || ids[len(ids)-1] != id) {
			ids = append(ids, id)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if _, err := tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_reminder(event_uid,user_id,space_id,minutes) VALUES(?,?,?,0)"), e.UID, id, e.SpaceID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_notice(event_uid,user_id,version,kind,start_ts,due_ts,push_after) VALUES(?,?,?,'NEW',?,?,?)"), e.UID, id, e.Version, e.Start, now, now); err != nil {
			return err
		}
	}
	return nil
}
