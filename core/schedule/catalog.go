package schedule

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"golang.org/x/text/unicode/norm"

	"github.com/usememos/memos/store"
)

const catalogRetention = 7 * 24 * time.Hour
const catalogPageSize = 24

// CatalogQuery selects events or a directory of artists or venues.
type CatalogQuery struct {
	View, Query, ArtistKey, VenueKey, Period string
	Offset                                   int
}

// CatalogProfile identifies an artist or venue across source listings.
type CatalogProfile struct {
	Key, Name, URL string
	Count          int
}

// CatalogEvent has public facts and an optional link scoped to the requesting space.
type CatalogEvent struct {
	MatchReason, MatchName string
	Key, Source, Label     string
	Synced                 int64
	Stale, Subscribed      bool
	Item                   Listing
	Artists                []CatalogProfile
	Venue                  CatalogProfile
}

// CatalogPage contains a stable page of one directory.
type CatalogPage struct {
	Topics      []DiscussionTopic
	Archive     *ArchiveProgress
	Stats       *store.ArchiveStats
	Discovery   []DiscoveryInfo
	Events      []CatalogEvent
	Profiles    []CatalogProfile
	Total, Next int
}

// CatalogDiscussionTag keeps topics stable across renames, sources and date
// changes. A topic always needs a space filter when reading or writing posts.
func CatalogDiscussionTag(kind, key string) string {
	digest := sha256.Sum256([]byte(key))
	return "catalog/" + kind + "/" + hex.EncodeToString(digest[:16])
}

// ArchiveProfile converts a credit into a navigable directory entry.
func ArchiveProfile(row store.ArchiveCredit) CatalogProfile {
	profile := CatalogProfile{Key: row.Key, Name: row.Name, Count: row.Count}
	if id := EventernoteID(row.Key); id != "" {
		profile.URL = eventernoteSite + "/actors/" + id
	}
	if id, ok := strings.CutPrefix(row.Key, "place:"); ok {
		profile.URL = eventernoteSite + "/places/" + id
	}
	return profile
}

func catalogName(s string) string {
	s = strings.ToLower(strings.Join(strings.Fields(norm.NFKC.String(s)), " "))
	for _, alias := range []string{"水树奈奈", "水樹奈奈", "nana mizuki", "mizuki nana"} {
		s = strings.ReplaceAll(s, alias, "水樹奈々")
	}
	s = strings.ReplaceAll(s, "コミックマーケット", "comiket")
	s = strings.ReplaceAll(s, "コミケ", "comiket")
	return strings.ReplaceAll(s, "love live!", "ラブライブ")
}

func isCatalogSource(source string) bool {
	return isDiscovery(source) || source == "comiket" || source == "nana" || source == "lovelive" || EventernoteID(source) != ""
}

func catalogKey(source string, l Listing) string {
	if isDiscovery(source) || EventernoteID(source) != "" {
		return "eventernote:" + l.Key
	}
	return source + ":" + l.Key
}

func profilesFor(l Listing) ([]CatalogProfile, CatalogProfile) {
	var people []CatalogProfile
	seen := map[string]bool{}
	lineup := l.Lineup
	if len(lineup) == 0 {
		// Older snapshots and sources without artist links have a flat lineup.
		for _, name := range strings.FieldsFunc(l.Cast, artistSeparator) {
			name = strings.TrimSpace(name)
			lineup = append(lineup, Performer{Name: name, ID: l.PerformerIDs[name]})
		}
	}
	for _, performer := range lineup {
		name := performer.Name
		key := catalogName(name)
		if key == "" {
			continue
		}
		person := CatalogProfile{Key: "name:" + key, Name: name}
		id := performer.ID
		if id == "" && key == "水樹奈々" {
			id = "28"
		}
		if id != "" {
			person.Key = "eventernote:" + id
			person.URL = eventernoteSite + "/actors/" + id
		}
		if !seen[person.Key] {
			people = append(people, person)
			seen[person.Key] = true
		}
	}
	var venue CatalogProfile
	if l.Venue != "" {
		venue = CatalogProfile{Key: "name:" + catalogName(l.Venue), Name: l.Venue}
		if l.VenueID != "" {
			venue.Key = "place:" + l.VenueID
			venue.URL = eventernoteSite + "/places/" + l.VenueID
		}
	}
	return people, venue
}

func catalogLabel(source string, l Listing) string {
	switch source {
	case discoveryLatest, discoveryWeek:
		return "Eventernote"
	case "nana":
		return "水樹奈々"
	case "comiket":
		return "Comiket"
	case "lovelive":
		return "Love Live!"
	default:
		return "Eventernote · " + l.Artist
	}
}

// SearchCatalog projects the artist and venue directories from the same persisted
// snapshots as the event index. No group-created event is ever a catalog input.
func SearchCatalog(ctx context.Context, s *store.Store, spaceID int32, q CatalogQuery, now time.Time) (CatalogPage, error) {
	switch q.View {
	case "HISTORY", "FORWARD", "ALL_ARTISTS", "ALL_VENUES", "STATS", "TIMELINE":
		return searchArchive(ctx, s, q, now)
	}
	var page CatalogPage
	page.Discovery = discoveryInfo()
	sources, err := s.CatalogSources(ctx, now.Add(-catalogRetention).Unix())
	if err != nil {
		return page, err
	}
	feeds, err := s.ScheduleFeeds(ctx, spaceID, 0)
	if err != nil {
		return page, err
	}
	active := map[string]bool{}
	bindings := map[string]Listing{}
	for _, f := range feeds {
		if !isCatalogSource(f.Source) {
			continue
		}
		active[f.Source] = f.Enabled
		entries, err := FeedListings(f)
		if err != nil {
			return page, err
		}
		for _, l := range entries {
			if l.UID != "" {
				bindings[catalogKey(f.Source, l)] = l
			}
		}
	}
	today := now.In(time.FixedZone("JST", 9*3600)).Format(time.DateOnly)
	events := map[string]CatalogEvent{}
	for _, src := range sources {
		if !isCatalogSource(src.Source) {
			continue
		}
		if isDiscovery(src.Source) {
			for i, info := range page.Discovery {
				if info.Source == src.Source && info.Status != "OFF" {
					page.Discovery[i] = DiscoveryInfo{Source: src.Source, Status: src.Status, Synced: src.Synced, Next: src.Next}
				}
			}
		}
		if src.Synced < now.Add(-catalogRetention).Unix() {
			continue
		}
		var entries []Listing
		if err = json.Unmarshal([]byte(src.Snapshot), &entries); err != nil {
			return page, err
		}
		for _, l := range entries {
			if l.Cancelled || (l.End > 0 && l.End <= now.Unix()) || (l.End == 0 && l.Day < today) {
				continue
			}
			key := catalogKey(src.Source, l)
			synced := src.Synced
			if l.Observed != 0 {
				synced = l.Observed
			}
			if synced < now.Add(-catalogRetention).Unix() {
				continue
			}
			stale := src.Status != "OK" || src.Next <= now.Unix() || synced < now.Add(-24*time.Hour).Unix()
			if previous, ok := events[key]; ok {
				first := earliestDiscovery(previous.Item.Discovered, l.Discovered)
				if (!previous.Stale && stale) || (previous.Stale == stale && previous.Synced >= synced) {
					previous.Item.Discovered = first
					events[key] = previous
					continue
				}
				l.Discovered = first
			}
			l.UID = ""
			l.Status = "AVAILABLE"
			if l.Start == 0 {
				l.Status = "DATE_ONLY"
			}
			if l.NeedsCheck {
				l.Status = "CHECK"
			}
			if local, ok := bindings[key]; ok {
				l.UID = local.UID
				if local.Status == "SYNCED" && local.Start == l.Start && l.Start > 0 && !l.NeedsCheck {
					l.Status = "SYNCED"
				} else {
					l.Status = "LOCAL"
				}
			}
			people, venue := profilesFor(l)
			events[key] = CatalogEvent{Key: key, Source: src.Source, Label: catalogLabel(src.Source, l), Synced: synced, Stale: stale, Subscribed: active[src.Source], Item: l, Artists: people, Venue: venue}
		}
	}
	needle := catalogName(q.Query)
	directory := map[string]CatalogProfile{}
	updated := map[string]int64{}
	add := func(p CatalogProfile, e CatalogEvent) {
		if p.Key == "" {
			return
		}
		before := directory[p.Key]
		if updated[p.Key] < e.Synced || (updated[p.Key] == e.Synced && p.Name < before.Name) {
			p.Count = before.Count
			before = p
			updated[p.Key] = e.Synced
		}
		before.Count++
		directory[p.Key] = before
	}
	for _, e := range events {
		if q.View == "LATEST" && e.Item.Discovered == 0 {
			continue
		}
		if q.VenueKey != "" && e.Venue.Key != q.VenueKey {
			continue
		}
		if q.ArtistKey != "" && !slices.ContainsFunc(e.Artists, func(a CatalogProfile) bool { return a.Key == q.ArtistKey }) {
			continue
		}
		switch q.View {
		case "ARTISTS":
			for _, p := range e.Artists {
				add(p, e)
			}
		case "VENUES":
			add(e.Venue, e)
		default:
			l := e.Item
			if needle == "" || strings.Contains(catalogName(strings.Join([]string{l.Title, l.Venue, l.Cast, l.Day, e.Label}, " ")), needle) {
				page.Events = append(page.Events, e)
			}
		}
	}
	for _, p := range directory {
		if needle == "" || strings.Contains(catalogName(p.Name), needle) {
			page.Profiles = append(page.Profiles, p)
		}
	}
	slices.SortFunc(page.Profiles, func(a, b CatalogProfile) int {
		return cmp.Or(cmp.Compare(b.Count, a.Count), strings.Compare(a.Name, b.Name), strings.Compare(a.Key, b.Key))
	})
	slices.SortFunc(page.Events, func(a, b CatalogEvent) int {
		if q.View == "LATEST" && a.Item.Discovered != b.Item.Discovered {
			return cmp.Compare(b.Item.Discovered, a.Item.Discovered)
		}
		return cmp.Or(strings.Compare(a.Item.Day, b.Item.Day), cmp.Compare(max(a.Item.Start, a.Item.PartialStart), max(b.Item.Start, b.Item.PartialStart)), strings.Compare(a.Key, b.Key))
	})
	page.Total = len(page.Events) + len(page.Profiles)
	start := min(max(0, q.Offset), page.Total)
	end := min(start+catalogPageSize, page.Total)
	if end < page.Total {
		page.Next = end
	}
	if len(page.Events) > 0 {
		page.Events = page.Events[start:end]
	} else {
		page.Profiles = page.Profiles[start:end]
	}
	return page, nil
}
