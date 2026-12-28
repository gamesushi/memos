package store

import (
	"context"
	"database/sql"
	"errors"
)

// CatalogSource stores public source data only. There is one row per source across all spaces.
type CatalogSource struct {
	Source, Status, Snapshot                    string
	Revision, LeaseUntil, Checked, Synced, Next int64
}

const catalogColumns = "source,revision,lease_until,checked_ts,synced_ts,next_ts,status,snapshot"

func (c *CatalogSource) scan(row interface{ Scan(...any) error }) error {
	return row.Scan(&c.Source, &c.Revision, &c.LeaseUntil, &c.Checked, &c.Synced, &c.Next, &c.Status, &c.Snapshot)
}

// ClaimCatalogSource returns cached data or grants one worker a short lease.
// No transaction remains open while the worker reads a remote site.
func (s *Store) ClaimCatalogSource(ctx context.Context, source string, now int64) (CatalogSource, bool, error) {
	var c CatalogSource
	db := s.driver.GetDB()
	read := func() error {
		return c.scan(db.QueryRowContext(ctx, s.scheduleSQL("SELECT "+catalogColumns+" FROM schedule_catalog WHERE source=?"), source))
	}
	err := read()
	if errors.Is(err, sql.ErrNoRows) {
		q := "INSERT INTO schedule_catalog (" + catalogColumns + ") VALUES (?,0,0,0,0,0,'QUEUED','[]')"
		if s.profile.Driver == "mysql" {
			q += " ON DUPLICATE KEY UPDATE source=source"
		} else {
			q += " ON CONFLICT (source) DO NOTHING"
		}
		if _, err = db.ExecContext(ctx, s.scheduleSQL(q), source); err != nil {
			return c, false, err
		}
		err = read()
	}
	if err != nil || c.Next > now || c.LeaseUntil > now {
		return c, false, err
	}
	r, err := db.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_catalog SET revision=revision+1,lease_until=? WHERE source=? AND revision=? AND next_ts<=? AND lease_until<=?"), now+120, source, c.Revision, now, now)
	if err != nil {
		return c, false, err
	}
	n, err := r.RowsAffected()
	if err != nil || n != 1 {
		return c, false, err
	}
	c.Revision++
	return c, true, nil
}

// SaveCatalogSource atomically replaces a snapshot unless a later worker took over.
func (s *Store) SaveCatalogSource(ctx context.Context, c CatalogSource) error {
	r, err := s.driver.GetDB().ExecContext(ctx, s.scheduleSQL("UPDATE schedule_catalog SET lease_until=0,checked_ts=?,synced_ts=?,next_ts=?,status=?,snapshot=? WHERE source=? AND revision=? AND lease_until>0"), c.Checked, c.Synced, c.Next, c.Status, c.Snapshot, c.Source, c.Revision)
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil {
		return err
	} else if n != 1 {
		return errors.New("catalog lease expired")
	}
	return nil
}

// HasCatalogAudience reports whether a space exists before fetching discovery pages.
func (s *Store) HasCatalogAudience(ctx context.Context) (bool, error) {
	var present bool
	err := s.driver.GetDB().QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM space)").Scan(&present)
	return present, err
}

// CatalogSources also returns failed first attempts, so the UI can report backoff.
func (s *Store) CatalogSources(ctx context.Context, since int64) ([]CatalogSource, error) {
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL("SELECT "+catalogColumns+" FROM schedule_catalog WHERE synced_ts>=? OR checked_ts>=? ORDER BY synced_ts DESC,source"), since, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []CatalogSource
	for rows.Next() {
		var c CatalogSource
		if err := c.scan(rows); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// PruneCatalogSources removes abandoned snapshots without touching any space calendar.
func (s *Store) PruneCatalogSources(ctx context.Context, before int64) error {
	_, err := s.driver.GetDB().ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_catalog WHERE checked_ts<? AND lease_until<? AND NOT EXISTS (SELECT 1 FROM schedule_feed f WHERE f.source=schedule_catalog.source AND f.enabled=1)"), before, before)
	return err
}
