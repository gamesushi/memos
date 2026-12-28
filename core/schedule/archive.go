package schedule

import (
	"context"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/pkg/errors"
	"golang.org/x/net/html"

	"github.com/usememos/memos/store"
)

const archiveSource = "eventernote:archive"
const archiveStart = "1980-01-01"

type archivePosition struct {
	Day  string
	Page int
}

type archiveRetry struct {
	Position archivePosition
	Missing  bool
	After    int64
}

// ArchiveProgress is the persisted history and upcoming cursor and its recovery queue.
type ArchiveProgress struct {
	History, Upcoming, CatchUp archivePosition
	Retries                    []archiveRetry
	Pages, Turn                int
	Status                     string `json:"-"`
	Synced, Next               int64  `json:"-"`
}

func readProgress(c store.CatalogSource, now time.Time) (ArchiveProgress, error) {
	today := now.In(time.FixedZone("JST", 9*3600))
	p := ArchiveProgress{Status: c.Status, Synced: c.Synced, Next: c.Next}
	if c.Snapshot != "" && c.Snapshot != "[]" {
		if err := json.Unmarshal([]byte(c.Snapshot), &p); err != nil {
			return p, err
		}
	} else {
		p.History = archivePosition{today.AddDate(0, 0, -1).Format(time.DateOnly), 1}
		p.Upcoming = archivePosition{today.Format(time.DateOnly), 1}
		p.CatchUp = p.Upcoming
	}
	if p.Upcoming.Day < today.Format(time.DateOnly) || p.Upcoming.Day > today.AddDate(0, 0, 90).Format(time.DateOnly) {
		p.Upcoming = archivePosition{today.Format(time.DateOnly), 1}
	}
	if p.Status == "" {
		p.Status = "QUEUED"
	}
	if !discoveryEnabled() {
		p.Status = "OFF"
	}
	return p, nil
}

// next interleaves the backwards scan with future dates, daily rollover and retries.
func (p *ArchiveProgress) next(now time.Time) (archivePosition, string, int) {
	today := now.In(time.FixedZone("JST", 9*3600))
	day := today.Format(time.DateOnly)
	p.Turn++
	if p.Turn%4 == 0 {
		for i, r := range p.Retries {
			if r.After <= now.Unix() {
				return r.Position, "retry", i
			}
		}
	}
	if p.CatchUp.Day < day && p.Turn%2 == 1 {
		return p.CatchUp, "catchup", -1
	}
	if p.History.Day >= archiveStart && p.Turn%3 != 2 {
		return p.History, "history", -1
	}
	return p.Upcoming, "upcoming", -1
}

func (p *ArchiveProgress) advance(pos archivePosition, task string, index int, more bool) {
	if more {
		pos.Page++
	} else {
		step := 1
		if task == "history" {
			step = -1
		}
		day, _ := time.Parse(time.DateOnly, pos.Day)
		pos = archivePosition{day.AddDate(0, 0, step).Format(time.DateOnly), 1}
	}
	switch task {
	case "catchup":
		p.CatchUp = pos
	case "history":
		p.History = pos
	case "upcoming":
		p.Upcoming = pos
	case "retry":
		if more {
			p.Retries[index] = archiveRetry{Position: pos}
		} else {
			p.Retries = append(p.Retries[:index], p.Retries[index+1:]...)
		}
	}
}

func archivePath(pos archivePosition) string {
	path := "/events/month/" + pos.Day
	if pos.Page > 1 {
		path += "/" + strconv.Itoa(pos.Page) + "?facet=1&limit=30"
	}
	return path
}

// readArchivePage follows only numbered pages for the requested day, never arbitrary links.
func readArchivePage(ctx context.Context, read pageReader, pos archivePosition) ([]Listing, bool, error) {
	if _, err := time.Parse(time.DateOnly, pos.Day); err != nil || pos.Page < 1 || pos.Page > 1000 {
		return nil, false, errors.New("invalid archive cursor")
	}
	doc, err := read(ctx, eventernoteSite+archivePath(pos))
	if err != nil {
		return nil, false, err
	}
	countPattern := regexp.MustCompile("([0-9,]+)件のイベントが見つかりました")
	total := -1
	var list *html.Node
	active := 0
	more := false
	for n := range doc.Descendants() {
		switch {
		case n.Data == "p" && hasClass(n, "t2"):
			if parts := countPattern.FindStringSubmatch(pageText(n)); parts != nil {
				total, err = strconv.Atoi(strings.ReplaceAll(parts[1], ",", ""))
				if err != nil {
					return nil, false, err
				}
			}
		case n.Data == "div" && hasClass(n, "gb_event_list"):
			list = n
		case n.Data == "div" && hasClass(n, "pagination"):
			for child := range n.Descendants() {
				if child.Data == "li" && hasClass(child, "active") {
					active, _ = strconv.Atoi(pageText(child))
				}
				if child.Data == "a" && attr(child, "href") == archivePath(archivePosition{pos.Day, pos.Page + 1}) {
					more = true
				}
			}
		}
	}
	if total == 0 && pos.Page == 1 {
		return nil, false, nil
	}
	if list == nil || total < 1 || (active != 0 && active != pos.Page) || (pos.Page > 1 && active != pos.Page) || more != (total > pos.Page*30) {
		return nil, false, errors.New("unrecognized archive pagination")
	}
	items, err := parseEventernoteRows(list, "", "")
	if err != nil {
		return nil, false, err
	}
	if len(items) == 0 || len(items) != min(30, total-(pos.Page-1)*30) {
		return nil, false, errors.New("incomplete archive page")
	}
	for _, item := range items {
		if item.Day != pos.Day {
			return nil, false, errors.New("unexpected archive date")
		}
	}
	return items, more, nil
}

func archiveRows(items []Listing, now time.Time) ([]store.ArchiveEvent, error) {
	var events []store.ArchiveEvent
	for _, l := range items {
		if l.UID != "" || !strings.HasPrefix(l.Key, "/events/") || l.URL != eventernoteSite+l.Key {
			continue
		}
		l.Status = ""
		if l.Observed == 0 {
			l.Observed = now.Unix()
		}
		raw, err := json.Marshal(l)
		if err != nil {
			return nil, err
		}
		e := store.ArchiveEvent{Key: l.Key, Day: l.Day, Start: max(l.Start, l.PartialStart), Observed: l.Observed, Payload: string(raw), Search: catalogName(strings.Join([]string{l.Day, l.Title, l.Cast, l.Venue}, " "))}
		people, venue := profilesFor(l)
		add := func(p CatalogProfile, kind string) {
			if p.Key != "" && len(p.Key) <= 64 {
				e.Credits = append(e.Credits, store.ArchiveCredit{Key: p.Key, Kind: kind, Name: p.Name, Search: catalogName(p.Name)})
			}
		}
		for _, person := range people {
			add(person, "ARTISTS")
		}
		add(venue, "VENUES")
		events = append(events, e)
	}
	return events, nil
}

// syncArchive consumes at most one public index page in a run. Its cursor and
// records are committed together under the same lease as discovery snapshots.
func syncArchive(ctx context.Context, s *store.Store, cache map[string]cachedListings, read pageReader, now time.Time) error {
	if !discoveryEnabled() || cache[archiveSource].expires.After(now) || (cache["eventernote"].err == nil && cache["eventernote"].expires.After(time.Now())) {
		return nil
	}
	present, err := s.HasCatalogAudience(ctx)
	if err != nil || !present {
		return err
	}
	c, claimed, err := s.ClaimCatalogSource(ctx, archiveSource, now.Unix())
	if err != nil {
		return err
	}
	if !claimed {
		cache[archiveSource] = cachedListings{expires: time.Unix(c.Next, 0)}
		return nil
	}
	p, err := readProgress(c, now)
	if err != nil {
		return err
	}
	until, err := s.EventernoteRetryAfter(ctx)
	if err != nil {
		return err
	}
	if until > now.Unix() {
		c.Checked = now.Unix()
		c.Status = "BLOCKED"
		c.Next = until
		if err := s.SaveCatalogSource(ctx, c); err != nil {
			return err
		}
		cache[archiveSource] = cachedListings{expires: time.Unix(until, 0)}
		return nil
	}
	pos, task, index := p.next(now)
	items, more, fetchErr := readArchivePage(ctx, read, pos)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	cache["eventernote"] = cachedListings{expires: time.Now().Add(3 * time.Second)}
	c.Checked = now.Unix()
	c.Next = now.Add(2 * time.Minute).Unix()
	var records []store.ArchiveEvent
	switch {
	case errors.As(fetchErr, new(sourceDenied)):
		c.Status = "BLOCKED"
		c.Next = now.Add(24 * time.Hour).Unix()
		cache["eventernote"] = cachedListings{err: fetchErr, expires: time.Unix(c.Next, 0)}
	case fetchErr != nil:
		c.Status = "ERROR"
		retry := archiveRetry{Position: pos, After: now.Add(time.Hour).Unix()}
		missing := errors.As(fetchErr, new(missingPage))
		if missing {
			retry.Missing = true
			c.Status = "GAP"
		}
		if index >= 0 {
			if missing && p.Retries[index].Missing && pos.Page == 1 {
				p.advance(pos, task, index, false)
			} else {
				retry.After = now.Add(24 * time.Hour).Unix()
				p.Retries[index] = retry
			}
		} else {
			p.Retries = append(p.Retries, retry)
			p.advance(pos, task, index, false)
		}
		if !missing {
			c.Next = now.Add(time.Hour).Unix()
		}
	default:
		records, err = archiveRows(items, now)
		if err != nil {
			return err
		}
		p.advance(pos, task, index, more)
		p.Pages++
		// Successful revisits also clear an outstanding retry for the same page.
		if index < 0 {
			for i := len(p.Retries) - 1; i >= 0; i-- {
				if p.Retries[i].Position == pos {
					p.Retries = append(p.Retries[:i], p.Retries[i+1:]...)
				}
			}
		}
		c.Status = "OK"
		c.Synced = now.Unix()
	}
	data, err := json.Marshal(p)
	if err != nil {
		return err
	}
	c.Snapshot = string(data)
	if err = s.SaveCatalogPage(ctx, c, records); err != nil {
		return err
	}
	cache[archiveSource] = cachedListings{expires: time.Unix(c.Next, 0)}
	return nil
}

func searchArchive(ctx context.Context, s *store.Store, q CatalogQuery, now time.Time) (CatalogPage, error) {
	var page CatalogPage
	c, err := s.CatalogJob(ctx, archiveSource)
	if err != nil {
		return page, err
	}
	p, err := readProgress(c, now)
	if err != nil {
		return page, err
	}
	page.Archive = &p
	today := now.In(time.FixedZone("JST", 9*3600)).Format(time.DateOnly)
	filter := store.ArchiveQuery{Search: catalogName(q.Query), Artist: q.ArtistKey, Venue: q.VenueKey, Upcoming: q.View == "FORWARD", Today: today, Offset: q.Offset, Limit: catalogPageSize}
	if q.View == "ALL_ARTISTS" || q.View == "ALL_VENUES" {
		filter.Kind = strings.TrimPrefix(q.View, "ALL_")
	}
	data, err := s.SearchArchive(ctx, filter)
	if err != nil {
		return page, err
	}
	page.Total = data.Total
	if q.Offset+catalogPageSize < page.Total {
		page.Next = q.Offset + catalogPageSize
	}
	for _, row := range data.Profiles {
		profile := CatalogProfile{Key: row.Key, Name: row.Name, Count: row.Count}
		if id := EventernoteID(row.Key); id != "" {
			profile.URL = eventernoteSite + "/actors/" + id
		}
		if id, ok := strings.CutPrefix(row.Key, "place:"); ok {
			profile.URL = eventernoteSite + "/places/" + id
		}
		page.Profiles = append(page.Profiles, profile)
	}
	for _, row := range data.Events {
		var item Listing
		if err := json.Unmarshal([]byte(row.Payload), &item); err != nil {
			return page, err
		}
		item.UID = ""
		item.Status = "ARCHIVED"
		if item.NeedsCheck {
			item.Status = "CHECK"
		}
		people, venue := profilesFor(item)
		page.Events = append(page.Events, CatalogEvent{Key: catalogKey(discoveryLatest, item), Source: archiveSource, Label: "Eventernote", Synced: row.Observed, Stale: filter.Upcoming && row.Observed < now.Add(-24*time.Hour).Unix(), Item: item, Artists: people, Venue: venue})
	}
	return page, nil
}
