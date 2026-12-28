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

// Performer keeps an artist link separate from the display text, which can contain punctuation.
type Performer struct{ Name, ID string }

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

	return parseEventernoteRows(list, artist, id)
}

func parseEventernoteRows(list *html.Node, artist, id string) ([]Listing, error) {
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
		seenArtists := map[string]bool{}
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
					parts := artistLink.FindStringSubmatch(href)
					if len(parts) == 2 && !seenArtists[parts[1]] {
						if name := pageText(n); name != "" {
							seenArtists[parts[1]] = true
							cast = append(cast, name)
							l.Lineup = append(l.Lineup, Performer{Name: name, ID: parts[1]})
						}
					}
				}
			}
		}
		if l.Key == "" || l.Day == "" || l.Title == "" {
			if id == "" {
				continue
			}
			return nil, errors.New("invalid Eventernote event")
		}
		if len(cast) == 0 && artist != "" {
			cast = append(cast, artist)
			l.Lineup = append(l.Lineup, Performer{Name: artist, ID: id})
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
		if strings.Contains(l.Title, "コミックマーケット") || strings.Contains(l.Title, "コミケ") || strings.Contains(strings.ToLower(l.Title), "comiket") {
			l.Kind = "convention"
		}
		items = append(items, l)
	}
	return items, nil
}
