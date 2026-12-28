package schedule

import (
	"context"
	"encoding/json"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/lithammer/shortuuid/v4"
	"github.com/pkg/errors"

	"github.com/usememos/memos/store"
)

func artistSeparator(r rune) bool { return r == ',' || r == '、' || r == '，' }

// Artists extracts the lineup only from the structured portion of an event.
func Artists(description string) []string {
	header, _, ok := strings.Cut(description, "\n\n")
	if !ok || (!strings.HasPrefix(header, "[Fan event: concert]\n") && !strings.HasPrefix(header, "[Fan event: convention]\n")) {
		return nil
	}
	for line := range strings.SplitSeq(header, "\n") {
		if cast, ok := strings.CutPrefix(line, "artists: "); ok {
			return strings.FieldsFunc(cast, artistSeparator)
		}
	}
	return nil
}

func (l Listing) description() string {
	lines := []string{"[Fan event: " + l.Kind + "]"}
	if l.Cast != "" {
		lines = append(lines, "artists: "+l.Cast)
	}
	if l.Doors != "" {
		lines = append(lines, "doors: "+l.Doors)
	}
	if l.URL != "" {
		lines = append(lines, "source: "+l.URL)
	}
	return strings.Join(lines, "\n") + "\n\n" + l.Notes
}

// FeedListings returns the last successful snapshot, even after a network failure.
func FeedListings(f store.ScheduleFeed) ([]Listing, error) {
	if f.Snapshot == "" {
		return nil, nil
	}
	var items []Listing
	err := json.Unmarshal([]byte(f.Snapshot), &items)
	return items, err
}

func (l Listing) zone() string {
	if l.Zone == "" {
		return "Asia/Tokyo"
	}
	return l.Zone
}

func (l Listing) event(f store.ScheduleFeed) *store.ScheduleEvent {
	return &store.ScheduleEvent{UID: shortuuid.New(), CreatorID: f.AdminID, SpaceID: f.SpaceID, Title: l.Title, Location: l.Venue, Description: l.description(), TimeZone: l.zone(), Start: l.Start, End: l.End, WeeklyCount: 1, State: "PUBLISHED", Artists: Artists(l.description())}
}

func mergeListing(e *store.ScheduleEvent, old, next Listing) (string, bool) {
	if e.State != "PUBLISHED" {
		return "CANCELLED", false
	}
	if next.Cancelled {
		e.State = "CANCELLED"
		return "CANCELLED", true
	}
	if next.Start == 0 {
		return "CHECK", false
	}
	if e.WeeklyCount != 1 || e.Start != old.Start || e.End != old.End {
		return "MANUAL", false
	}
	changed := false
	manual := false
	if e.Start != next.Start || e.End != next.End {
		e.Start, e.End = next.Start, next.End
		changed = true
	}
	merge := func(field *string, before, after string) {
		if *field == after {
			return
		}
		if *field == before {
			*field = after
			changed = true
		} else {
			manual = true
		}
	}
	merge(&e.TimeZone, old.zone(), next.zone())
	merge(&e.Title, old.Title, next.Title)
	merge(&e.Location, old.Venue, next.Venue)
	// Preserve local meeting points, ticket details and free-form notes.
	if e.Description == old.description() {
		merge(&e.Description, old.description(), next.description())
	} else {
		header, notes, ok := strings.Cut(e.Description, "\n\n")
		if ok {
			lines := strings.Split(header, "\n")
			for i, line := range lines {
				switch {
				case strings.HasPrefix(line, "artists: "):
					merge(&lines[i], "artists: "+old.Cast, "artists: "+next.Cast)
				case strings.HasPrefix(line, "doors: "):
					merge(&lines[i], "doors: "+old.Doors, "doors: "+next.Doors)
				}
			}
			e.Description = strings.Join(lines, "\n") + "\n\n" + notes
		}
		if old.Cast != next.Cast && !strings.Contains(e.Description, "artists: "+next.Cast) {
			manual = true
		}
	}
	if manual {
		return "MANUAL", changed
	}
	return "SYNCED", changed
}

func reconcile(ctx context.Context, s *store.Store, f store.ScheduleFeed, incoming []Listing, now time.Time) error {
	previous, err := FeedListings(f)
	if err != nil {
		return err
	}
	today := now.In(time.FixedZone("JST", 9*3600)).Format(time.DateOnly)
	old := map[string]Listing{}
	for _, item := range previous {
		old[item.Key] = item
	}
	var items []Listing
	var changes []*store.ScheduleEvent
	// Two subscribed artists can share a bill. The first linked feed keeps
	// ownership across time changes, including when an artist joins later.
	linked := map[string]bool{}
	if EventernoteID(f.Source) != "" {
		feeds, err := s.ScheduleFeeds(ctx, f.SpaceID, 0)
		if err != nil {
			return err
		}
		for _, other := range feeds {
			if other.Source == f.Source || EventernoteID(other.Source) == "" {
				continue
			}
			rows, err := FeedListings(other)
			if err != nil {
				return err
			}
			for _, row := range rows {
				if row.UID != "" {
					linked[row.Key] = true
				}
			}
		}
	}
	for _, l := range incoming {
		before, exists := old[l.Key]
		delete(old, l.Key)
		if l.Cancelled {
			if !exists {
				continue
			}
			l = before
			l.Cancelled = true
		}
		if l.Day < today && (l.End == 0 || l.End < now.Unix()) && !l.Cancelled {
			continue
		}
		l.UID = before.UID
		switch {
		case before.Status == "DUPLICATE" || linked[l.Key]:
			l.Status = "DUPLICATE"
		case l.UID != "":
			found, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{ViewerID: f.AdminID, SpaceID: f.SpaceID, UID: l.UID})
			if err != nil {
				return err
			}
			if len(found) == 0 {
				return errors.New("linked schedule event missing")
			}
			e := found[0]
			var changed bool
			l.Status, changed = mergeListing(e, before, l)
			if l.Status == "CHECK" {
				l = before
				l.Status = "CHECK"
			}
			if changed {
				if err := Validate(e); err != nil {
					return err
				}
				changes = append(changes, e)
			}
		case l.Cancelled:
			continue
		case l.NeedsCheck:
			l.Status = "CHECK"
		case l.Start == 0:
			l.Status = "DATE_ONLY"
		case l.End <= now.Unix():
			continue
		default:
			e := l.event(f)
			if err := Validate(e); err != nil {
				return err
			}
			// Existing manual drafts that were already published are never silently adopted.
			events, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{ViewerID: f.AdminID, SpaceID: f.SpaceID, Start: e.Start, End: e.Start + 1})
			if err != nil {
				return err
			}
			duplicate := slices.ContainsFunc(events, func(other *store.ScheduleEvent) bool {
				return other.Start == e.Start && (other.Title == e.Title || (l.URL != "" && strings.Contains(other.Description, "source: "+l.URL+"\n")))
			})
			if duplicate {
				l.Status = "DUPLICATE"
			} else {
				l.Status = "SYNCED"
				l.UID = e.UID
				changes = append(changes, e)
			}
		}
		items = append(items, l)
	}
	for _, l := range previous {
		if _, missing := old[l.Key]; missing && (l.Day >= today || l.End > now.Unix()) {
			if l.Status != "CANCELLED" {
				l.Status = "CHECK"
			}
			items = append(items, l)
		}
	}
	slices.SortStableFunc(items, func(a, b Listing) int { return strings.Compare(a.Day, b.Day) })
	snapshot, err := json.Marshal(items)
	if err != nil {
		return err
	}
	f.Snapshot = string(snapshot)
	f.Checked = now.Unix()
	f.Synced = f.Checked
	f.Status = "OK"
	if f.Next <= now.Unix() {
		f.Next = now.Add(6 * time.Hour).Unix()
	}
	return s.ApplyScheduleFeed(ctx, f, changes)
}

type cachedListings struct {
	items   []Listing
	err     error
	expires time.Time
}

// publicListings reads only approved web sources. The private ICS file and group
// reconciliation output must never enter the shared catalog.
func publicListings(ctx context.Context, s *store.Store, cache map[string]cachedListings, read pageReader, source string, now time.Time) (cachedListings, error) {
	if !isCatalogSource(source) {
		return cachedListings{}, errors.New("not a public schedule source")
	}
	if entry := cache[source]; entry.expires.After(now) {
		return entry, nil
	}
	c, claimed, err := s.ClaimCatalogSource(ctx, source, now.Unix())
	if err != nil {
		return cachedListings{}, err
	}
	var result cachedListings
	if !claimed {
		if c.Next <= now.Unix() {
			// Another worker is fetching this source.
			return result, nil
		}
		result.expires = time.Unix(c.Next, 0)
		switch c.Status {
		case "OK":
			if err := json.Unmarshal([]byte(c.Snapshot), &result.items); err != nil {
				return result, err
			}
		case "BLOCKED":
			result.err = sourceDenied{}
		default:
			result.err = errors.New("source unavailable")
		}
		cache[source] = result
		return result, nil
	}
	actor := EventernoteID(source) != "" || isDiscovery(source)
	const host = "eventernote"
	if actor {
		until, err := s.EventernoteRetryAfter(ctx)
		if err != nil {
			return result, err
		}
		if until > now.Unix() {
			cache[host] = cachedListings{err: sourceDenied{}, expires: time.Unix(until, 0)}
		}
	}
	if actor && cache[host].err != nil && cache[host].expires.After(now) {
		result = cache[host]
	} else {
		if actor {
			if delay := time.Until(cache[host].expires); delay > 0 {
				select {
				case <-ctx.Done():
					return result, ctx.Err()
				case <-time.After(delay):
				}
			}
		}
		loadCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
		if isDiscovery(source) {
			result.items, result.err = loadDiscovery(loadCtx, source, read, now, c.Snapshot)
		} else {
			result.items, result.err = loadOfficial(loadCtx, source, read)
		}
		cancel()
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		if actor {
			cache[host] = cachedListings{expires: time.Now().Add(3 * time.Second)}
		}
	}
	c.Checked = now.Unix()
	switch {
	case errors.As(result.err, new(sourceDenied)):
		c.Status = "BLOCKED"
		if result.expires.IsZero() {
			result.expires = now.Add(24 * time.Hour)
		}
		if actor {
			cache[host] = result
		}
	case result.err != nil:
		c.Status = "ERROR"
		result.expires = now.Add(time.Hour)
	default:
		raw, err := json.Marshal(result.items)
		if err != nil {
			return result, err
		}
		c.Status = "OK"
		c.Snapshot = string(raw)
		c.Synced = c.Checked
		result.expires = now.Add(6 * time.Hour)
		if isDiscovery(source) {
			result.expires = now.Add(time.Hour)
		}
	}
	c.Next = result.expires.Unix()
	var records []store.ArchiveEvent
	if actor && result.err == nil {
		var fresh []Listing
		for _, l := range result.items {
			if l.Observed == 0 || l.Observed == now.Unix() {
				fresh = append(fresh, l)
			}
		}
		records, err = archiveRows(fresh, now)
		if err != nil {
			return result, err
		}
	}
	if err := s.SaveCatalogPage(ctx, c, records); err != nil {
		return cachedListings{}, err
	}
	cache[source] = result
	return result, nil
}

func syncDue(ctx context.Context, s *store.Store, cache map[string]cachedListings, read pageReader, now time.Time) error {
	for source, entry := range cache {
		if !entry.expires.After(now) {
			delete(cache, source)
		}
	}
	feeds, err := s.ScheduleFeeds(ctx, 0, now.Unix())
	if err != nil {
		return err
	}
	for _, f := range feeds {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !f.Enabled {
			if err := s.ApplyScheduleFeed(ctx, f, nil); err != nil {
				return err
			}
			continue
		}
		var result cachedListings
		if f.Source == "calendar" {
			result = cache[f.Source]
			if result.expires.IsZero() {
				result.items, result.err = loadOfficial(ctx, f.Source, read)
				result.expires = now.Add(15 * time.Minute)
				cache[f.Source] = result
			}
			f.Next = now.Add(6 * time.Hour).Unix()
		} else {
			result, err = publicListings(ctx, s, cache, read, f.Source, now)
			if err != nil {
				return err
			}
			if result.expires.IsZero() {
				continue
			}
			f.Next = result.expires.Unix()
		}
		err = result.err
		if err == nil {
			err = reconcile(ctx, s, f, result.items, now)
		}
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			slog.Warn("schedule sync failed; retaining previous calendar", "source", f.Source, "space", f.SpaceID)
			f.Checked = now.Unix()
			f.Status = "ERROR"
			if result.err == nil || f.Source == "calendar" {
				f.Next = now.Add(time.Hour).Unix()
			}
			if errors.As(err, new(sourceDenied)) {
				f.Status = "BLOCKED"
			}
			if err := s.ApplyScheduleFeed(ctx, f, nil); err != nil {
				return err
			}
		}
	}
	return nil
}

// RunFeeds polls persisted subscriptions until server shutdown. The per-source
// cache shares public results across Spaces; it contains no membership data.
func RunFeeds(ctx context.Context, s *store.Store) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	cache := map[string]cachedListings{}
	var pruneAfter time.Time
	for {
		if now := time.Now(); now.After(pruneAfter) {
			if err := s.PruneCatalogSources(ctx, now.Add(-catalogRetention).Unix()); err != nil && ctx.Err() == nil {
				slog.Warn("could not prune unused public listings", "error", err)
			}
			pruneAfter = now.Add(24 * time.Hour)
		}
		if err := syncDue(ctx, s, cache, readPage, time.Now()); err != nil && ctx.Err() == nil {
			slog.Warn("could not refresh schedule feeds", "error", err)
		}
		if err := syncDiscovery(ctx, s, cache, readPage, time.Now()); err != nil && ctx.Err() == nil {
			slog.Warn("could not refresh Eventernote discovery", "error", err)
		}
		if err := syncArchive(ctx, s, cache, readPage, time.Now()); err != nil && ctx.Err() == nil {
			slog.Warn("could not update Eventernote archive", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
