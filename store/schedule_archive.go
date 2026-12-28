package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// ArchiveEvent is a public event record, without any local membership or publication state.
type ArchiveEvent struct {
	Key, Day, Search, Payload string
	Start, Observed           int64
	Credits                   []ArchiveCredit
}

// ArchiveCredit identifies one artist or venue appearing in the archive.
type ArchiveCredit struct {
	Key, Kind, Name, Search string
	Count                   int
}

// ArchiveQuery selects a directory or a page of event records.
type ArchiveQuery struct {
	Kind, Artist, Venue, Search, Today, Period string
	Upcoming                                   bool
	Limit, Offset                              int
}

// ArchiveResult holds one page from the public archive.
type ArchiveResult struct {
	Total    int
	Events   []ArchiveEvent
	Profiles []ArchiveCredit
}

// CatalogJob returns a persisted cursor without claiming the next page.
func (s *Store) CatalogJob(ctx context.Context, source string) (CatalogSource, error) {
	var c CatalogSource
	err := c.scan(s.driver.GetDB().QueryRowContext(ctx, s.scheduleSQL("SELECT "+catalogColumns+" FROM schedule_catalog WHERE source=?"), source))
	if errors.Is(err, sql.ErrNoRows) {
		return CatalogSource{}, nil
	}
	return c, err
}

func (s *Store) writeArchiveEvent(ctx context.Context, tx *sql.Tx, e ArchiveEvent) error {
	var checked int64
	err := tx.QueryRowContext(ctx, s.scheduleSQL("SELECT observed_ts FROM schedule_archive_event WHERE event_key=?"), e.Key).Scan(&checked)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		_, err = tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_archive_event(event_key,event_day,start_ts,observed_ts,search_text,payload) VALUES(?,?,?,?,?,?)"), e.Key, e.Day, e.Start, e.Observed, e.Search, e.Payload)
	case err != nil:
		return err
	case checked >= e.Observed:
		return nil
	default:
		if _, err = tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_archive_credit WHERE event_key=?"), e.Key); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_archive_event SET event_day=?,start_ts=?,observed_ts=?,search_text=?,payload=? WHERE event_key=?"), e.Day, e.Start, e.Observed, e.Search, e.Payload, e.Key)
	}
	if err != nil {
		return err
	}
	for len(e.Credits) > 0 {
		size := min(64, len(e.Credits))
		args := make([]any, 0, size*5)
		for _, c := range e.Credits[:size] {
			args = append(args, e.Key, c.Key, c.Kind, c.Name, c.Search)
		}
		q := "INSERT INTO schedule_archive_credit(event_key,profile_key,kind,display_name,search_name) VALUES " + strings.TrimSuffix(strings.Repeat("(?,?,?,?,?),", size), ",")
		if _, err = tx.ExecContext(ctx, s.scheduleSQL(q), args...); err != nil {
			return err
		}
		e.Credits = e.Credits[size:]
	}
	return nil
}

// SearchArchive filters and paginates in the database, without loading every historical snapshot.
func (s *Store) SearchArchive(ctx context.Context, q ArchiveQuery) (ArchiveResult, error) {
	var out ArchiveResult
	var where, columns, order string
	var args []any
	if q.Kind != "" {
		columns = "profile_key,MAX(display_name),COUNT(*)"
		where = " FROM schedule_archive_credit WHERE kind=?"
		args = []any{q.Kind}
		order = " GROUP BY profile_key ORDER BY COUNT(*) DESC, profile_key"
	} else {
		columns = "e.payload,e.observed_ts"
		where = " FROM schedule_archive_event e WHERE e.event_day<?"
		order = " ORDER BY e.event_day DESC,e.start_ts DESC,e.event_key"
		if q.Upcoming {
			where = " FROM schedule_archive_event e WHERE e.event_day>=?"
			order = " ORDER BY e.event_day,e.start_ts,e.event_key"
		}
		args = []any{q.Today}
		if q.Period != "" {
			from, to := q.Period, q.Period
			if len(q.Period) == 4 {
				from += "-01-01"
				to += "-12-31"
			}
			where = " FROM schedule_archive_event e WHERE e.event_day BETWEEN ? AND ?"
			order = " ORDER BY e.event_day,e.start_ts,e.event_key"
			args = []any{from, to}
		}
		for _, key := range []string{q.Artist, q.Venue} {
			if key != "" {
				where += " AND EXISTS (SELECT 1 FROM schedule_archive_credit c WHERE c.event_key=e.event_key AND c.profile_key=?)"
				args = append(args, key)
			}
		}
	}
	if q.Search != "" {
		column := "e.search_text"
		if q.Kind != "" {
			column = "search_name"
		}
		escaped := strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(q.Search)
		where += " AND " + column + " LIKE ? ESCAPE '!'"
		args = append(args, "%"+escaped+"%")
	}
	count := "SELECT COUNT(*)"
	if q.Kind != "" {
		count = "SELECT COUNT(DISTINCT profile_key)"
	}
	db := s.driver.GetDB()
	if err := db.QueryRowContext(ctx, s.scheduleSQL(count+where), args...).Scan(&out.Total); err != nil {
		return out, err
	}
	rows, err := db.QueryContext(ctx, s.scheduleSQL("SELECT "+columns+where+order+" LIMIT ? OFFSET ?"), append(args, q.Limit, q.Offset)...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		if q.Kind != "" {
			p := ArchiveCredit{Kind: q.Kind}
			if err := rows.Scan(&p.Key, &p.Name, &p.Count); err != nil {
				return out, err
			}
			out.Profiles = append(out.Profiles, p)
		} else {
			var e ArchiveEvent
			if err := rows.Scan(&e.Payload, &e.Observed); err != nil {
				return out, err
			}
			out.Events = append(out.Events, e)
		}
	}
	return out, rows.Err()
}
