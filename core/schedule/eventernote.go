package schedule

import (
	"context"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/pkg/errors"
	"golang.org/x/net/html"
)

const eventernoteSite = "https://www.eventernote.com"

// EventernoteID accepts only a canonical numeric actor ID, never a member-supplied URL.
func EventernoteID(source string) string {
	id, ok := strings.CutPrefix(source, "eventernote:")
	if !ok || len(id) == 0 || len(id) > 10 || id[0] == '0' || strings.Trim(id, "0123456789") != "" {
		return ""
	}
	return id
}

func hasClass(node *html.Node, class string) bool {
	for name := range strings.FieldsSeq(attr(node, "class")) {
		if name == class {
			return true
		}
	}
	return false
}

// loadEventernote reads only the recent events section of a public artist page.
func loadEventernote(ctx context.Context, id string, read pageReader) ([]Listing, error) {
	doc, err := read(ctx, eventernoteSite+"/actors/"+id)
	if err != nil {
		return nil, err
	}
	var artist string
	var list *html.Node
	for n := range doc.Descendants() {
		if n.Data == "h2" {
			if name, ok := strings.CutSuffix(pageText(n), "のイベント・ライブ情報(直近3ヶ月)"); ok {
				artist = strings.TrimSpace(name)
			}
		}
		if artist != "" && n.Data == "div" && hasClass(n, "gb_event_list") {
			list = n
			break
		}
	}
	if list == nil || utf8.RuneCountInString(artist) > 200 {
		return nil, errors.New("unrecognized artist schedule")
	}

	artistLink := regexp.MustCompile("^/actors/(?:[^/]+/)?([1-9][0-9]{0,9})$")
	venueLink := regexp.MustCompile("^/places/([1-9][0-9]{0,11})$")
	eventLink := regexp.MustCompile("^/events/([1-9][0-9]{0,11})$")
	date := regexp.MustCompile("^[0-9]{4}-[0-9]{2}-[0-9]{2}")
	times := regexp.MustCompile("開場 *([0-9]{1,2}:[0-9]{2}|-) *開演 *([0-9]{1,2}:[0-9]{2}|-) *終演 *([0-9]{1,2}:[0-9]{2}|-)")
	var items []Listing
	for row := range list.Descendants() {
		if row.Data != "li" || !hasClass(row, "clearfix") {
			continue
		}
		l := Listing{Kind: "concert", Artist: artist, Notes: "Eventernote 社区资料 · 时间请以主办方为准 / Community listing, verify times with the organizer."}
		l.PerformerIDs = map[string]string{artist: id}
		var cast []string
		var clock []string
		for n := range row.Descendants() {
			switch {
			case n.Data == "div" && hasClass(n, "date"):
				l.Day = date.FindString(pageText(n))
			case n.Data == "span" && hasClass(n, "s"):
				clock = times.FindStringSubmatch(pageText(n))
			case n.Data == "a":
				href := attr(n, "href")
				switch {
				case n.Parent.Data == "h4" && eventLink.MatchString(href):
					l.Key = href
					l.URL = eventernoteSite + href
					l.Title = pageText(n)
				case venueLink.MatchString(href):
					l.Venue = pageText(n)
					l.VenueID = strings.TrimPrefix(href, "/places/")
				case strings.HasPrefix(href, "/actors/"):
					if name := pageText(n); name != "" {
						cast = append(cast, name)
						if parts := artistLink.FindStringSubmatch(href); parts != nil {
							l.PerformerIDs[name] = parts[1]
						}
					}
				}
			}
		}
		if l.Key == "" || l.Day == "" || l.Title == "" {
			return nil, errors.New("invalid Eventernote event")
		}
		if len(cast) == 0 {
			cast = append(cast, artist)
		}
		l.Cast = strings.Join(cast, "、")
		if clock != nil {
			start, end := jst(l.Day, clock[2]), jst(l.Day, clock[3])
			if doors := jst(l.Day, clock[1]); doors > 0 && (start == 0 || doors <= start) {
				l.Doors = clock[1] + " JST"
			}
			if start > 0 && end > start {
				l.Start, l.End = start, end
			} else if start > 0 {
				l.PartialStart = start
			}
		}
		// Community edits alone must not cancel a published event.
		if strings.Contains(l.Title, "中止") || strings.Contains(l.Title, "延期") || strings.Contains(l.Title, "キャンセル") || utf8.RuneCountInString(l.Title) > 200 || utf8.RuneCountInString(l.Venue) > 300 || utf8.RuneCountInString(l.Cast) > 7000 {
			l.NeedsCheck = true
			l.Start, l.End = 0, 0
		}
		items = append(items, l)
	}
	return items, nil
}
