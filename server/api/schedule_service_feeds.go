package api

import (
	"context"
	"slices"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
)

func feedTime(t int64) string {
	if t == 0 {
		return ""
	}
	return time.Unix(t, 0).UTC().Format(time.RFC3339)
}

func scheduleFeedItem(l schedule.Listing) *apipb.ScheduleFeedItem {
	return &apipb.ScheduleFeedItem{
		Title: l.Title, Date: l.Day, Url: l.URL, Uid: l.UID, Status: l.Status,
		Venue: l.Venue, Artists: l.Cast, Doors: l.Doors, Kind: l.Kind, Notes: l.Notes,
		StartTime: feedTime(max(l.Start, l.PartialStart)), EndTime: feedTime(l.End),
	}
}

// ListScheduleCatalog searches public listings with links to this space only.
func (s *APIService) ListScheduleCatalog(ctx context.Context, r *apipb.ListScheduleCatalogRequest) (*apipb.ListScheduleCatalogResponse, error) {
	user, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	if !slices.Contains([]string{"", "RECOMMENDED", "EVENTS", "ARTISTS", "VENUES", "LATEST", "HISTORY", "FORWARD", "ALL_ARTISTS", "ALL_VENUES", "STATS", "TIMELINE"}, r.View) || r.Offset < 0 || len(r.Query) > 1024 || len(r.ArtistKey) > 2048 || len(r.VenueKey) > 2048 {
		return nil, status.Error(codes.InvalidArgument, "invalid catalog query")
	}
	if r.View == "TIMELINE" {
		layout := time.DateOnly
		if len(r.Period) == 4 {
			layout = "2006"
		}
		if _, err := time.Parse(layout, r.Period); err != nil {
			return nil, status.Error(codes.InvalidArgument, "invalid archive period")
		}
	} else if r.Period != "" {
		return nil, status.Error(codes.InvalidArgument, "unexpected archive period")
	}
	if r.View == "STATS" && (r.ArtistKey != "" && r.VenueKey != "" || r.Offset != 0 || r.Query != "") {
		return nil, status.Error(codes.InvalidArgument, "invalid statistics scope")
	}
	var page schedule.CatalogPage
	if r.View == "RECOMMENDED" {
		if r.Offset != 0 || r.ArtistKey != "" || r.VenueKey != "" || r.Query != "" {
			return nil, status.Error(codes.InvalidArgument, "unexpected recommendation filters")
		}
		page, err = schedule.Recommend(ctx, s.Store, m.SpaceID, user.ID, time.Now())
	} else {
		page, err = schedule.SearchCatalog(ctx, s.Store, m.SpaceID, schedule.CatalogQuery{Period: r.Period, View: r.View, Query: r.Query, ArtistKey: r.ArtistKey, VenueKey: r.VenueKey, Offset: int(r.Offset)}, time.Now())
	}
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot load shared catalog")
	}
	profile := func(kind string, p schedule.CatalogProfile) *apipb.ScheduleCatalogProfile {
		return &apipb.ScheduleCatalogProfile{DiscussionTag: schedule.CatalogDiscussionTag(kind, p.Key), Key: p.Key, Name: p.Name, Url: p.URL, EventCount: int32(p.Count)}
	}
	out := &apipb.ListScheduleCatalogResponse{Total: int32(page.Total), NextOffset: int32(page.Next)}
	for _, topic := range page.Topics {
		out.Topics = append(out.Topics, &apipb.ScheduleDiscussionTopic{Tag: topic.Tag, Title: topic.Title})
	}
	if p := page.Archive; p != nil {
		out.Archive = &apipb.ScheduleArchiveProgress{Status: p.Status, HistoryDay: p.History.Day, HistoryPage: int32(p.History.Page), UpcomingDay: p.Upcoming.Day, UpcomingPage: int32(p.Upcoming.Page), SyncedAt: feedTime(p.Synced), NextCheck: feedTime(p.Next), PendingRetries: int32(len(p.Retries)), PagesRead: int32(p.Pages)}
	}
	if stats := page.Stats; stats != nil {
		info := &apipb.ScheduleCatalogStats{EventCount: int32(stats.Events), UpcomingCount: int32(stats.Upcoming), ArtistCount: int32(stats.Artists), VenueCount: int32(stats.Venues), FirstDay: stats.FirstDay, LastDay: stats.LastDay}
		for _, y := range stats.Years {
			info.Years = append(info.Years, &apipb.ScheduleCatalogYear{Year: y.Year, EventCount: int32(y.Count)})
		}
		for _, a := range stats.TopArtists {
			info.TopArtists = append(info.TopArtists, profile("artist", schedule.ArchiveProfile(a)))
		}
		for _, v := range stats.TopVenues {
			info.TopVenues = append(info.TopVenues, profile("venue", schedule.ArchiveProfile(v)))
		}
		out.Stats = info
	}
	for _, d := range page.Discovery {
		out.Discovery = append(out.Discovery, &apipb.ScheduleDiscoveryStatus{Source: d.Source, Status: d.Status, SyncedAt: feedTime(d.Synced), NextCheck: feedTime(d.Next)})
	}
	kind := "artist"
	if r.View == "VENUES" || r.View == "ALL_VENUES" {
		kind = "venue"
	}
	for _, p := range page.Profiles {
		out.Profiles = append(out.Profiles, profile(kind, p))
	}
	for _, e := range page.Events {
		entry := &apipb.ScheduleCatalogEvent{DiscussionTag: schedule.CatalogDiscussionTag("show", e.Key), Key: e.Key, Source: e.Source, SourceLabel: e.Label, SyncedAt: feedTime(e.Synced), Stale: e.Stale, Subscribed: e.Subscribed, Item: scheduleFeedItem(e.Item)}
		entry.MatchReason, entry.MatchName = e.MatchReason, e.MatchName
		if e.Source == "space" {
			entry.DiscussionTag = "event/" + e.Item.UID
		}
		if e.Venue.Key != "" {
			entry.Venue = profile("venue", e.Venue)
		}
		for _, a := range e.Artists {
			entry.Artists = append(entry.Artists, profile("artist", a))
		}
		out.Events = append(out.Events, entry)
	}
	return out, nil
}

// ListScheduleFeeds exposes only public listing metadata to current members.
func (s *APIService) ListScheduleFeeds(ctx context.Context, r *apipb.ListScheduleFeedsRequest) (*apipb.ListScheduleFeedsResponse, error) {
	_, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	feeds, err := s.Store.ScheduleFeeds(ctx, m.SpaceID, 0)
	if err != nil {
		return nil, status.Error(codes.Internal, "cannot list schedule sources")
	}
	out := &apipb.ListScheduleFeedsResponse{}
	sources := schedule.Sources()
	for _, f := range feeds {
		if !slices.Contains(sources, f.Source) {
			sources = append(sources, f.Source)
		}
	}
	for _, source := range sources {
		info := &apipb.ScheduleFeed{Source: source, Status: "OFF"}
		for _, f := range feeds {
			if f.Source != source {
				continue
			}
			info.Enabled = f.Enabled
			info.Status = f.Status
			info.CheckedAt = feedTime(f.Checked)
			info.SyncedAt = feedTime(f.Synced)
			info.NextCheck = feedTime(f.Next)
			items, err := schedule.FeedListings(f)
			if err != nil {
				return nil, status.Error(codes.Internal, "cannot read schedule source")
			}
			if len(items) > 0 {
				info.Artist = items[0].Artist
			}
			if !f.Enabled {
				break
			}
			for _, l := range items {
				info.Items = append(info.Items, scheduleFeedItem(l))
			}
		}
		out.Feeds = append(out.Feeds, info)
	}
	return out, nil
}

// SetScheduleFeed authorizes background imports without fetching a client-provided URL.
func (s *APIService) SetScheduleFeed(ctx context.Context, r *apipb.SetScheduleFeedRequest) (*apipb.SetScheduleFeedResponse, error) {
	u, m, err := s.scheduleActor(ctx, r.Parent)
	if err != nil {
		return nil, err
	}
	if err := requireSpaceAdministrator(m); err != nil {
		return nil, err
	}
	if schedule.EventernoteID(r.Source) == "" && !slices.Contains(schedule.Sources(), r.Source) && !(r.Source == "calendar" && !r.Enabled) {
		return nil, status.Error(codes.InvalidArgument, "unknown schedule source")
	}
	if err := s.Store.ConfigureScheduleFeed(ctx, m.SpaceID, u.ID, r.Source, r.Enabled); err != nil {
		return nil, status.Error(codes.Aborted, "membership changed or source unavailable")
	}
	return &apipb.SetScheduleFeedResponse{}, nil
}
