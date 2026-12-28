package schedule

import (
	"io"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/pkg/errors"
)

// Calendar imports are operator-provided public files, never paths or URLs from group members.
func calendarFile(path string) ([]Listing, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	const limit = 2 << 20
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || len(data) > limit {
		return nil, errors.New("invalid calendar size")
	}
	return parseCalendar(string(data))
}

func parseCalendar(raw string) ([]Listing, error) {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	raw = strings.NewReplacer("\n ", "", "\n\t", "").Replace(raw)
	raw = strings.TrimSpace(strings.TrimPrefix(raw, "\ufeff"))
	if !strings.HasPrefix(raw, "BEGIN:VCALENDAR\n") || !strings.HasSuffix(raw, "\nEND:VCALENDAR") {
		return nil, errors.New("incomplete calendar")
	}
	var result []Listing
	var item *Listing
	decode := strings.NewReplacer("\\n", " ", "\\N", " ", "\\,", ",", "\\;", ";", "\\\\", "\\")
	var nested int
	var private bool
	for _, line := range strings.Split(raw, "\n") {
		field, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key, params, _ := strings.Cut(field, ";")
		key = strings.ToUpper(strings.TrimSpace(key))
		if line == "BEGIN:VEVENT" {
			if item != nil {
				return nil, errors.New("nested event")
			}
			item = &Listing{Kind: "concert"}
			private = false
			continue
		}
		if item == nil {
			continue
		}
		if key == "BEGIN" {
			nested++
			continue
		}
		if key == "END" && nested > 0 {
			nested--
			continue
		}
		if nested > 0 {
			continue
		}
		switch key {
		case "UID":
			item.Key = strings.TrimSpace(value)
		case "CLASS":
			private = private || !strings.EqualFold(value, "PUBLIC")
		case "STATUS":
			item.Cancelled = strings.EqualFold(value, "CANCELLED")
		case "SUMMARY":
			item.Title = decode.Replace(value)
		case "LOCATION":
			item.Venue = decode.Replace(value)
		case "X-ARTISTS":
			item.Cast = decode.Replace(value)
		case "URL":
			link, err := url.Parse(value)
			if err == nil && link.Scheme == "https" && link.Hostname() != "" && link.User == nil {
				item.URL = value
			}
		case "CATEGORIES":
			for _, category := range strings.Split(value, ",") {
				if strings.EqualFold(category, "convention") {
					item.Kind = "convention"
				}
			}
		case "RRULE", "RECURRENCE-ID", "RDATE", "EXDATE":
			return nil, errors.New("expand recurring events before import")
		case "DTSTART", "DTEND":
			if len(value) == 8 {
				day, err := time.Parse("20060102", value)
				if err != nil {
					return nil, err
				}
				if key == "DTSTART" {
					item.Day = day.Format(time.DateOnly)
				}
				continue
			}
			var t time.Time
			var err error
			if strings.HasSuffix(value, "Z") {
				t, err = time.Parse("20060102T150405Z", value)
			} else {
				zone, ok := strings.CutPrefix(params, "TZID=")
				if !ok || zone == "" || zone == "Local" {
					return nil, errors.New("missing calendar time zone")
				}
				loc, errZone := time.LoadLocation(zone)
				if errZone != nil {
					return nil, errZone
				}
				t, err = time.ParseInLocation("20060102T150405", value, loc)
			}
			if err != nil {
				return nil, err
			}
			if key == "DTSTART" {
				item.Start = t.Unix()
				item.Zone = t.Location().String()
				item.Day = t.Format(time.DateOnly)
			} else {
				item.End = t.Unix()
			}
		case "END":
			if value != "VEVENT" || item.Key == "" || len(item.Key) > 512 {
				return nil, errors.New("invalid event identity")
			}
			if item.End == 0 {
				item.Start = 0
			}
			if !private {
				result = append(result, *item)
			}
			item = nil
		}
	}
	if item != nil {
		return nil, errors.New("incomplete event")
	}
	return result, nil
}
