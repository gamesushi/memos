package schedule

import (
	"cmp"
	"slices"
	"strings"
	"time"

	"github.com/usememos/memos/store"
)

// ProfileVisit is one attended show or series, excluding private notes.
type ProfileVisit struct {
	UID, Title, Day, Venue string
	Start                  int64
	Artists                []string
	Series                 bool
}

// ProfileCount groups visits by performer or venue.
type ProfileCount struct {
	Name  string
	Count int
}

// ProfilePeriod holds annual or lifetime totals and optional named breakdowns.
type ProfilePeriod struct {
	Year                   string
	Shows, Artists, Venues int
	Performances, Checkins []ProfileCount
}

type profileBucket struct {
	shows           int
	artists, venues map[string]int
}

func rankedCounts(counts map[string]int) []ProfileCount {
	var list []ProfileCount
	for name, count := range counts {
		list = append(list, ProfileCount{name, count})
	}
	slices.SortFunc(list, func(a, b ProfileCount) int { return cmp.Or(cmp.Compare(b.Count, a.Count), cmp.Compare(a.Name, b.Name)) })
	return list
}

// FanHistory computes totals only from fan events. Summary viewers receive no
// event identifiers, dates, lineups or names, including in yearly breakdowns.
func FanHistory(data *store.FanProfileData, owner bool) ([]ProfilePeriod, []ProfileVisit, error) {
	detailed := owner || data.Visibility == "DETAILS"
	buckets := map[string]*profileBucket{}
	bucket := func(year string) *profileBucket {
		if buckets[year] == nil {
			buckets[year] = &profileBucket{artists: map[string]int{}, venues: map[string]int{}}
		}
		return buckets[year]
	}
	bucket("")
	display := func(names map[string]string, raw string) string {
		key := catalogName(raw)
		if names[key] == "" {
			names[key] = strings.TrimSpace(raw)
		}
		return names[key]
	}
	artistNames, venueNames := map[string]string{}, map[string]string{}
	var visits []ProfileVisit
	for _, event := range data.Events {
		if fanKind(event.Description) == "" {
			continue
		}
		zone, err := time.LoadLocation(event.TimeZone)
		if err != nil {
			return nil, nil, err
		}
		at := time.Unix(event.Start, 0).In(zone)
		visit := ProfileVisit{UID: event.UID, Title: event.Title, Day: at.Format(time.DateOnly), Start: event.Start, Series: event.WeeklyCount > 1, Venue: display(venueNames, event.Location)}
		seen := map[string]bool{}
		for _, raw := range Artists(event.Description) {
			name := display(artistNames, raw)
			if name != "" && !seen[name] {
				seen[name] = true
				visit.Artists = append(visit.Artists, name)
			}
		}
		for _, b := range []*profileBucket{bucket(""), bucket(at.Format("2006"))} {
			b.shows++
			for _, name := range visit.Artists {
				b.artists[name]++
			}
			if visit.Venue != "" {
				b.venues[visit.Venue]++
			}
		}
		if detailed {
			visits = append(visits, visit)
		}
	}
	var periods []ProfilePeriod
	for year, b := range buckets {
		p := ProfilePeriod{Year: year, Shows: b.shows, Artists: len(b.artists), Venues: len(b.venues)}
		if detailed {
			p.Performances = rankedCounts(b.artists)
			p.Checkins = rankedCounts(b.venues)
		}
		periods = append(periods, p)
	}
	slices.SortFunc(periods, func(a, b ProfilePeriod) int {
		if a.Year == "" || b.Year == "" {
			return cmp.Compare(a.Year, b.Year)
		}
		return cmp.Compare(b.Year, a.Year)
	})
	return periods, visits, nil
}
