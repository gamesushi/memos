// Package schedule validates space events and expands weekly occurrences.
package schedule

import (
	"strings"
	"time"
	_ "time/tzdata"
	"unicode/utf8"

	"github.com/pkg/errors"

	"github.com/usememos/memos/store"
)

// Validate normalizes a draft and records its last occurrence's exclusive end.
func Validate(e *store.ScheduleEvent) error {
	e.Title = strings.TrimSpace(e.Title)
	if e.Title == "" || utf8.RuneCountInString(e.Title) > 200 || utf8.RuneCountInString(e.Location) > 300 || utf8.RuneCountInString(e.Description) > 8000 {
		return errors.New("invalid schedule title, location or description")
	}
	if e.WeeklyCount == 0 {
		e.WeeklyCount = 1
	}
	if e.WeeklyCount < 1 || e.WeeklyCount > 52 {
		return errors.New("weekly count must be between 1 and 52")
	}
	if e.Start >= e.End || e.WeeklyCount > 1 && e.End-e.Start >= 7*86400 {
		return errors.New("invalid event duration")
	}
	if e.TimeZone == "" || e.TimeZone == "Local" || len(e.TimeZone) > 100 {
		return errors.New("invalid time zone")
	}
	zone, err := time.LoadLocation(e.TimeZone)
	if err != nil {
		return errors.New("invalid time zone")
	}
	first := time.Unix(e.Start, 0).In(zone)
	for i := 0; i < int(e.WeeklyCount); i++ {
		occurrence := first.AddDate(0, 0, 7*i)
		if occurrence.Hour() != first.Hour() || occurrence.Minute() != first.Minute() {
			return errors.New("weekly time falls in a daylight saving gap")
		}
		e.LastEnd = occurrence.Unix() + e.End - e.Start
	}
	if time.Unix(e.LastEnd, 0).UTC().Year() > 9999 {
		return errors.New("invalid event end")
	}
	return nil
}

// Starts returns overlaps in [from, to), preserving local start time across DST.
func Starts(e *store.ScheduleEvent, from, to int64) ([]string, error) {
	zone, err := time.LoadLocation(e.TimeZone)
	if err != nil {
		return nil, err
	}
	first := time.Unix(e.Start, 0).In(zone)
	var starts []string
	for i := 0; i < int(e.WeeklyCount); i++ {
		start := first.AddDate(0, 0, 7*i)
		if start.Unix() >= to {
			break
		}
		if start.Unix()+e.End-e.Start > from {
			starts = append(starts, start.UTC().Format(time.RFC3339))
		}
	}
	return starts, nil
}
