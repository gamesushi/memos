package store

import "context"

// ArchiveYear counts distinct archived events by Japanese calendar year.
type ArchiveYear struct {
	Year  string
	Count int
}

// ArchiveStats describes all indexed shows or those of a single artist or venue.
type ArchiveStats struct {
	Events, Upcoming, Artists, Venues int
	FirstDay, LastDay                 string
	Years                             []ArchiveYear
	TopArtists, TopVenues             []ArchiveCredit
}

// ScheduleArchiveStats aggregates event rows before looking at their credits,
// so a festival with a large cast still counts as one event.
func (s *Store) ScheduleArchiveStats(ctx context.Context, today, artist, venue string) (ArchiveStats, error) {
	var out ArchiveStats
	var join string
	var args []any
	if artist != "" || venue != "" {
		kind, key := "ARTISTS", artist
		if venue != "" {
			kind, key = "VENUES", venue
		}
		join = " JOIN schedule_archive_credit f ON f.event_key=e.event_key AND f.kind=? AND f.profile_key=?"
		args = []any{kind, key}
	}
	query := "SELECT SUBSTR(e.event_day,1,4),COUNT(*),SUM(CASE WHEN e.event_day>=? THEN 1 ELSE 0 END),MIN(e.event_day),MAX(e.event_day) FROM schedule_archive_event e" + join + " GROUP BY SUBSTR(e.event_day,1,4) ORDER BY 1 DESC"
	rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(query), append([]any{today}, args...)...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var y ArchiveYear
		var first, last string
		var upcoming int
		if err := rows.Scan(&y.Year, &y.Count, &upcoming, &first, &last); err != nil {
			return out, err
		}
		out.Years = append(out.Years, y)
		out.Events += y.Count
		out.Upcoming += upcoming
		out.FirstDay = first
		if out.LastDay == "" {
			out.LastDay = last
		}
	}
	if err := rows.Err(); err != nil || out.Events == 0 {
		return out, err
	}

	// Each event has at most one credit per profile. The window counts the
	// grouped profiles, including those outside the five displayed rows.
	ranking := "SELECT e.profile_key,MAX(e.display_name),COUNT(*),COUNT(*) OVER () FROM schedule_archive_credit e" + join + " WHERE e.kind=?"
	if join != "" {
		ranking += " AND e.profile_key<>f.profile_key"
	}
	ranking += " GROUP BY e.profile_key ORDER BY COUNT(*) DESC,e.profile_key LIMIT 5"
	leaders := func(kind string, total *int, top *[]ArchiveCredit) error {
		rows, err := s.driver.GetDB().QueryContext(ctx, s.scheduleSQL(ranking), append(args, kind)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			p := ArchiveCredit{Kind: kind}
			if err := rows.Scan(&p.Key, &p.Name, &p.Count, total); err != nil {
				return err
			}
			*top = append(*top, p)
		}
		return rows.Err()
	}
	if err := leaders("ARTISTS", &out.Artists, &out.TopArtists); err != nil {
		return out, err
	}
	if venue == "" {
		if err := leaders("VENUES", &out.Venues, &out.TopVenues); err != nil {
			return out, err
		}
	}
	return out, nil
}
