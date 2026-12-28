package store

import (
	"context"
	"strings"
)

// AttendedScheduleEvents returns explicit attendance records for published
// events only. One series contributes once, after its first occurrence ends.
func (s *Store) AttendedScheduleEvents(ctx context.Context, spaceID, userID int32, now int64) ([]ScheduleEvent, error) {
	const q = `SELECT e.uid,e.title,e.description,e.location FROM schedule_attendance a
 JOIN space_member m ON m.space_id=a.space_id AND m.user_id=a.user_id
 JOIN schedule_event e ON e.uid=a.event_uid AND e.space_id=a.space_id
 WHERE a.space_id=? AND a.user_id=? AND m.status='ACTIVE' AND a.choice='ATTENDED'
 AND e.state='PUBLISHED' AND e.end_ts<=? ORDER BY e.end_ts DESC,e.uid`
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), spaceID, userID, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var events []ScheduleEvent
	for rows.Next() {
		var e ScheduleEvent
		if err := rows.Scan(&e.UID, &e.Title, &e.Description, &e.Location); err != nil {
			return nil, err
		}
		events = append(events, e)
	}
	return events, rows.Err()
}

// ArchiveInterests resolves normalized names to stable topics even when no
// upcoming events are indexed for an artist or venue.
func (s *Store) ArchiveInterests(ctx context.Context, names []string) ([]ArchiveCredit, error) {
	if len(names) == 0 {
		return nil, nil
	}
	args := make([]any, len(names))
	for i, name := range names {
		args[i] = name
	}
	values := "(" + strings.TrimSuffix(strings.Repeat("?,", len(names)), ",") + ")"
	where := "search_name IN " + values
	// SQLite and Postgres use an expression index; MySQL indexes text prefixes directly.
	// Keep the exact comparison for names that share the indexed prefix.
	if s.profile.Driver != "mysql" {
		where += " AND SUBSTR(search_name,1,96) IN " + values
		for _, name := range names {
			r := []rune(name)
			args = append(args, string(r[:min(96, len(r))]))
		}
	}
	q := "SELECT kind,profile_key,search_name,MAX(display_name) FROM schedule_archive_credit WHERE " + where + " GROUP BY kind,profile_key,search_name ORDER BY COUNT(*) DESC,profile_key,search_name LIMIT 256"
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var profiles []ArchiveCredit
	for rows.Next() {
		var c ArchiveCredit
		if err := rows.Scan(&c.Kind, &c.Key, &c.Search, &c.Name); err != nil {
			return nil, err
		}
		profiles = append(profiles, c)
	}
	return profiles, rows.Err()
}

// ArchiveCandidates selects upcoming shows by credited profile before limiting
// the result. With no profile filter it supplies a small discovery sample.
func (s *Store) ArchiveCandidates(ctx context.Context, from, to string, now int64, keys []string) ([]ArchiveEvent, error) {
	q := "SELECT e.payload,e.observed_ts FROM schedule_archive_event e WHERE e.event_day BETWEEN ? AND ? AND (e.start_ts=0 OR e.start_ts>?)"
	args := []any{from, to, now}
	if len(keys) > 0 {
		q += " AND EXISTS (SELECT 1 FROM schedule_archive_credit c WHERE c.event_key=e.event_key AND c.profile_key IN (" + strings.TrimSuffix(strings.Repeat("?,", len(keys)), ",") + "))"
		for _, key := range keys {
			args = append(args, key)
		}
	}
	q += " ORDER BY e.event_day,e.start_ts,e.event_key LIMIT 96"
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(q), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []ArchiveEvent
	for rows.Next() {
		var e ArchiveEvent
		if err := rows.Scan(&e.Payload, &e.Observed); err != nil {
			return nil, err
		}
		list = append(list, e)
	}
	return list, rows.Err()
}
