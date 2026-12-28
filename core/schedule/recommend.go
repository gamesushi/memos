package schedule

import (
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/usememos/memos/store"
)

// DiscussionTopic is an address for a space-scoped memo query, never post content.
type DiscussionTopic struct{ Tag, Title string }

type preferences struct {
	follows, performers, venues map[string]int
	kinds                       map[string]bool
}

func fanKind(description string) string {
	for _, kind := range []string{"concert", "convention"} {
		if strings.HasPrefix(description, "[Fan event: "+kind+"]\n") {
			return kind
		}
	}
	return ""
}

func interests(plans *store.FanPlans, history []store.ScheduleEvent) preferences {
	p := preferences{map[string]int{}, map[string]int{}, map[string]int{}, map[string]bool{}}
	for _, name := range plans.Artists {
		p.follows[catalogName(name)] = 1
	}
	for _, e := range history {
		if name := catalogName(e.Location); name != "" {
			p.venues[name]++
		}
		if kind := fanKind(e.Description); kind != "" {
			p.kinds[kind] = true
		}
		seen := map[string]bool{}
		for _, name := range Artists(e.Description) {
			key := catalogName(name)
			if key != "" && !seen[key] {
				p.performers[key]++
				seen[key] = true
			}
		}
	}
	return p
}

func (p preferences) names() []string {
	weights := map[string]int{}
	for k, n := range p.venues {
		if n >= 2 {
			weights[k] = min(99, n)
		}
	}
	for k, n := range p.performers {
		weights[k] = 100 + min(99, n)
	}
	for k := range p.follows {
		weights[k] = 200
	}
	var names []string
	for k := range weights {
		names = append(names, k)
	}
	slices.SortFunc(names, func(a, b string) int { return cmp.Or(cmp.Compare(weights[b], weights[a]), cmp.Compare(a, b)) })
	return names[:min(len(names), 128)]
}

type suggestion struct {
	event CatalogEvent
	score int
}

func (p preferences) rank(e CatalogEvent) suggestion {
	score := 0
	e.MatchReason = "UPCOMING"
	if p.kinds[e.Item.Kind] {
		score = 1
		e.MatchReason = "SIMILAR"
	}
	if count := p.venues[catalogName(e.Venue.Name)]; count >= 2 {
		score += 10 + min(count, 9)
		e.MatchReason, e.MatchName = "VENUE", e.Venue.Name
	}
	best := 0
	for _, a := range e.Artists {
		name := catalogName(a.Name)
		if p.follows[name] > 0 {
			e.MatchReason, e.MatchName = "FOLLOW", a.Name
			return suggestion{e, score + 100}
		}
		if n := p.performers[name]; n > best {
			best = n
			e.MatchReason, e.MatchName = "PERFORMER", a.Name
		}
	}
	if best > 0 {
		score += 40 + min(best, 9)
	}
	return suggestion{e, score}
}

// localShow selects only the next not-yet-started occurrence of a published series.
func localShow(e *store.ScheduleEvent, now, until time.Time) (CatalogEvent, error) {
	kind := fanKind(e.Description)
	if kind == "" {
		return CatalogEvent{}, nil
	}
	starts, err := Starts(e, now.Unix(), until.Unix())
	if err != nil {
		return CatalogEvent{}, err
	}
	for _, date := range starts {
		start, err := time.Parse(time.RFC3339, date)
		if err != nil {
			return CatalogEvent{}, err
		}
		if !start.After(now) {
			continue
		}
		item := Listing{UID: e.UID, Title: e.Title, Venue: e.Location, Cast: strings.Join(Artists(e.Description), "、"), Start: start.Unix(), End: start.Unix() + e.End - e.Start, Kind: kind, Status: "SYNCED", Day: start.In(time.FixedZone("JST", 9*3600)).Format(time.DateOnly)}
		header, _, _ := strings.Cut(e.Description, "\n\n")
		for line := range strings.SplitSeq(header, "\n") {
			if source, ok := strings.CutPrefix(line, "source: "+eventernoteSite+"/events/"); ok && source != "" && strings.Trim(source, "0123456789") == "" {
				item.URL = eventernoteSite + "/events/" + source
			}
		}
		artists, venue := profilesFor(item)
		return CatalogEvent{Key: "space:" + e.UID, Source: "space", Item: item, Artists: artists, Venue: venue}, nil
	}
	return CatalogEvent{}, nil
}

// Recommend ranks private matches for the authenticated member. No recommendation
// data is written back into the shared catalog or anyone else's calendar.
func Recommend(ctx context.Context, s *store.Store, spaceID, userID int32, now time.Time) (CatalogPage, error) {
	var page CatalogPage
	plans, err := s.GetFanPlans(ctx, spaceID, userID)
	if err != nil {
		return page, err
	}
	history, err := s.AttendedScheduleEvents(ctx, spaceID, userID, now.Unix())
	if err != nil {
		return page, err
	}
	prefs := interests(plans, history)
	until := now.AddDate(0, 0, 90)
	jst := time.FixedZone("JST", 9*3600)
	from, to := now.In(jst).Format(time.DateOnly), until.In(jst).Format(time.DateOnly)
	events, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{ViewerID: userID, SpaceID: spaceID, Start: now.Unix(), End: until.Unix()})
	if err != nil {
		return page, err
	}
	var candidates []suggestion
	var personal, related []DiscussionTopic
	published := map[string]bool{}
	for _, e := range events {
		if plans.Attendance[e.UID] != "" {
			personal = append(personal, DiscussionTopic{"event/" + e.UID, e.Title})
		}
		local, err := localShow(e, now, until)
		if err != nil {
			return page, err
		}
		if local.Key == "" {
			continue
		}
		if local.Item.URL != "" {
			published[local.Item.URL] = true
			if plans.Attendance[e.UID] != "" {
				key := "eventernote:" + strings.TrimPrefix(local.Item.URL, eventernoteSite)
				related = append(related, DiscussionTopic{CatalogDiscussionTag("show", key), e.Title})
			}
		}
		if plans.Attendance[e.UID] == "" {
			candidates = append(candidates, prefs.rank(local))
		}
	}
	for _, e := range history {
		personal = append(personal, DiscussionTopic{"event/" + e.UID, e.Title})
	}
	profiles, err := s.ArchiveInterests(ctx, prefs.names())
	if err != nil {
		return page, err
	}
	var followed, other []string
	for _, c := range profiles {
		topic := DiscussionTopic{CatalogDiscussionTag("artist", c.Key), c.Name}
		switch {
		case c.Kind == "ARTISTS" && prefs.follows[c.Search] > 0:
			followed = append(followed, c.Key)
			personal = append(personal, topic)
		case c.Kind == "ARTISTS" && prefs.performers[c.Search] > 0:
			other = append(other, c.Key)
			related = append(related, topic)
		case c.Kind == "VENUES" && prefs.venues[c.Search] >= 2:
			other = append(other, c.Key)
			related = append(related, DiscussionTopic{CatalogDiscussionTag("venue", c.Key), c.Name})
		}
	}
	seen := map[string]bool{}
	for i, keys := range [][]string{followed, other, nil} {
		if i < 2 && len(keys) == 0 {
			continue
		}
		// A general sample is useful when there are no current matches.
		if i == 2 && slices.ContainsFunc(candidates, func(c suggestion) bool { return c.score > 1 }) {
			break
		}
		rows, err := s.ArchiveCandidates(ctx, from, to, now.Unix(), keys)
		if err != nil {
			return page, err
		}
		for _, r := range rows {
			var l Listing
			if err := json.Unmarshal([]byte(r.Payload), &l); err != nil {
				return page, err
			}
			start := max(l.Start, l.PartialStart)
			if l.Key == "" || seen[l.Key] || published[l.URL] || l.NeedsCheck || l.Cancelled || start > 0 && (start <= now.Unix() || start >= until.Unix()) {
				continue
			}
			seen[l.Key] = true
			l.UID = ""
			l.Status = "AVAILABLE"
			people, venue := profilesFor(l)
			entry := CatalogEvent{Key: catalogKey(discoveryLatest, l), Source: archiveSource, Label: "Eventernote", Synced: r.Observed, Item: l, Artists: people, Venue: venue}
			candidates = append(candidates, prefs.rank(entry))
		}
	}
	slices.SortFunc(candidates, func(a, b suggestion) int {
		x, y := a.event, b.event
		return cmp.Or(cmp.Compare(b.score, a.score), cmp.Compare(y.Item.Discovered, x.Item.Discovered), cmp.Compare(x.Item.Day, y.Item.Day), cmp.Compare(max(x.Item.Start, x.Item.PartialStart), max(y.Item.Start, y.Item.PartialStart)), cmp.Compare(x.Key, y.Key))
	})
	var shows []DiscussionTopic
	for _, pick := range candidates {
		if len(page.Events) == 12 || pick.score == 0 && len(page.Events) > 0 && candidates[0].score > 0 {
			break
		}
		e := pick.event
		page.Events = append(page.Events, e)
		if pick.score == 0 {
			continue
		}
		tag := CatalogDiscussionTag("show", e.Key)
		if e.Item.UID != "" {
			if e.Item.URL != "" {
				key := "eventernote:" + strings.TrimPrefix(e.Item.URL, eventernoteSite)
				related = append(related, DiscussionTopic{CatalogDiscussionTag("show", key), e.Item.Title})
			}
			tag = "event/" + e.Item.UID
		}
		shows = append(shows, DiscussionTopic{tag, e.Item.Title})
	}
	page.Total = len(page.Events)
	// Interleave the streams so large casts or long histories cannot crowd out
	// discussions of the current recommendations.
	topics := map[string]bool{}
	for i := 0; i < max(len(shows), len(personal), len(related)) && len(page.Topics) < 32; i++ {
		for _, group := range [][]DiscussionTopic{shows, personal, related} {
			if i < len(group) && !topics[group[i].Tag] && len(page.Topics) < 32 {
				topics[group[i].Tag] = true
				page.Topics = append(page.Topics, group[i])
			}
		}
	}
	return page, nil
}
