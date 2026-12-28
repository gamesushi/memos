package api

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestScheduleCatalogPermissions(t *testing.T) {
	ctx := t.Context()
	s := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, s, "catalog-owner", store.RoleUser)
	member := createSpaceTestUser(ctx, t, s, "catalog-member", store.RoleUser)
	admin, viewer := userCtx(ctx, owner.ID), userCtx(ctx, member.ID)
	space, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Concerts"}})
	require.NoError(t, err)
	q := &apipb.ListScheduleCatalogRequest{Parent: space.Name, View: "STATS"}
	_, err = s.ListScheduleCatalog(viewer, q)
	require.Equal(t, codes.NotFound, status.Code(err))
	inviteAndAcceptSpaceTestUser(ctx, t, s, owner, member, space, apipb.SpaceMember_USER)
	now := time.Now().UTC()
	c, ok, err := s.Store.ClaimCatalogSource(ctx, "eventernote:28", now.Unix())
	require.NoError(t, err)
	require.True(t, ok)
	raw, err := json.Marshal([]schedule.Listing{{Artist: "水樹奈々", Key: "/events/101", Kind: "concert", Title: "Summer concert", Venue: "Arena", VenueID: "17", Cast: "水樹奈々", Day: now.Add(48 * time.Hour).Format(time.DateOnly), UID: "must-never-be-exposed", Status: "SYNCED"}})
	require.NoError(t, err)
	c.Status = "OK"
	c.Snapshot = string(raw)
	c.Checked = now.Unix()
	c.Synced = c.Checked
	c.Next = now.Add(time.Hour).Unix()
	require.NoError(t, s.Store.SaveCatalogSource(ctx, c))
	for _, view := range []string{"ARTISTS", "VENUES", "EVENTS"} {
		q.View = view
		res, err := s.ListScheduleCatalog(viewer, q)
		require.NoError(t, err)
		require.EqualValues(t, 1, res.Total)
		switch view {
		case "ARTISTS":
			require.Equal(t, "eventernote:28", res.Profiles[0].Key)
		case "VENUES":
			require.Equal(t, "place:17", res.Profiles[0].Key)
		default:
			require.Empty(t, res.Events[0].Item.Uid)
			require.False(t, res.Events[0].Subscribed)
			require.Equal(t, "DATE_ONLY", res.Events[0].Item.Status)
			require.Equal(t, schedule.CatalogDiscussionTag("artist", "eventernote:28"), res.Events[0].Artists[0].DiscussionTag)
			require.Equal(t, schedule.CatalogDiscussionTag("venue", "place:17"), res.Events[0].Venue.DiscussionTag)
			require.Equal(t, schedule.CatalogDiscussionTag("show", "eventernote:/events/101"), res.Events[0].DiscussionTag)
		}
	}
	q.Query = "水树奈奈"
	res, err := s.ListScheduleCatalog(viewer, q)
	require.NoError(t, err)
	require.EqualValues(t, 1, res.Total)
	for _, view := range []string{"HISTORY", "FORWARD", "ALL_ARTISTS", "ALL_VENUES"} {
		res, err := s.ListScheduleCatalog(viewer, &apipb.ListScheduleCatalogRequest{Parent: space.Name, View: view})
		require.NoError(t, err)
		require.NotNil(t, res.Archive)
		require.NotEmpty(t, res.Archive.HistoryDay)
		require.Zero(t, res.Total)
	}
	stats, err := s.ListScheduleCatalog(viewer, &apipb.ListScheduleCatalogRequest{Parent: space.Name, View: "STATS"})
	require.NoError(t, err)
	require.NotNil(t, stats.Stats)
	for _, bad := range []*apipb.ListScheduleCatalogRequest{
		{View: "STATS", ArtistKey: "eventernote:1", VenueKey: "place:1"},
		{View: "TIMELINE", Period: "2029-02-29"},
		{View: "TIMELINE", Period: ""},
		{View: "EVENTS", Period: "2030"},
	} {
		bad.Parent = space.Name
		_, err = s.ListScheduleCatalog(viewer, bad)
		require.Equal(t, codes.InvalidArgument, status.Code(err))
	}
	q.Offset = -1
	_, err = s.ListScheduleCatalog(admin, q)
	require.Equal(t, codes.InvalidArgument, status.Code(err))
}

func TestScheduleFollowPublication(t *testing.T) {
	ctx := t.Context()
	s := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, s, "concert-owner", store.RoleUser)
	fan := createSpaceTestUser(ctx, t, s, "concert-fan", store.RoleUser)
	admin, member := userCtx(ctx, owner.ID), userCtx(ctx, fan.ID)
	space, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Concerts"}})
	require.NoError(t, err)
	inviteAndAcceptSpaceTestUser(ctx, t, s, owner, fan, space, apipb.SpaceMember_USER)
	_, err = s.SetFanPlan(member, &apipb.SetFanPlanRequest{Parent: space.Name, Target: &apipb.SetFanPlanRequest_Artist{Artist: "水树奈奈"}, Choice: "FOLLOW"})
	require.NoError(t, err)
	first := time.Now().UTC().Add(72 * time.Hour)
	create := func(actor context.Context, when time.Time) *apipb.ScheduleEvent {
		t.Helper()
		e, err := s.CreateScheduleEvent(actor, &apipb.CreateScheduleEventRequest{Parent: space.Name, Event: &apipb.ScheduleEvent{
			Title: "Concert", TimeZone: "UTC", StartTime: when.Format(time.RFC3339), EndTime: when.Add(time.Hour).Format(time.RFC3339),
			Description: "[Fan event: concert]\nartists: 水樹奈々\n\n",
		}})
		require.NoError(t, err)
		return e
	}
	assertNotices := func(want int) {
		t.Helper()
		items, err := s.Store.ListScheduleNotices(ctx, fan.ID, first.Unix())
		require.NoError(t, err)
		require.Len(t, items, want)
		for _, item := range items {
			require.Equal(t, "NEW", item.Kind)
		}
	}
	draft := create(member, first)
	assertNotices(0)
	_, err = s.UpdateScheduleEvent(admin, &apipb.UpdateScheduleEventRequest{Parent: space.Name, Uid: draft.Uid, Version: draft.Version, Action: "APPROVE"})
	require.NoError(t, err)
	assertNotices(1)
	create(admin, first.Add(24*time.Hour))
	assertNotices(2)
}

func TestScheduleFeedLifecycle(t *testing.T) {
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "off")
	ctx := t.Context()
	s := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, s, "festival-owner", store.RoleUser)
	fan := createSpaceTestUser(ctx, t, s, "festival-fan", store.RoleUser)
	admin, member := userCtx(ctx, owner.ID), userCtx(ctx, fan.ID)
	space, err := s.CreateSpace(admin, &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: "Music"}})
	require.NoError(t, err)
	inviteAndAcceptSpaceTestUser(ctx, t, s, owner, fan, space, apipb.SpaceMember_USER)
	file := filepath.Join(t.TempDir(), "official.ics")
	t.Setenv("MEMOS_SCHEDULE_ICS", file)
	for _, name := range []string{"Nova", "Luna"} {
		_, err := s.SetFanPlan(member, &apipb.SetFanPlanRequest{Parent: space.Name, Target: &apipb.SetFanPlanRequest_Artist{Artist: name}, Choice: "FOLLOW"})
		require.NoError(t, err)
	}
	toggle := func(who context.Context, source string, enable bool) error {
		_, err := s.SetScheduleFeed(who, &apipb.SetScheduleFeedRequest{Parent: space.Name, Source: source, Enabled: enable})
		return err
	}
	require.Equal(t, codes.PermissionDenied, status.Code(toggle(member, "calendar", true)))
	require.Equal(t, codes.InvalidArgument, status.Code(toggle(admin, "https://example.org/", true)))
	require.Equal(t, codes.InvalidArgument, status.Code(toggle(admin, "eventernote:28/../users", true)))
	for _, source := range []string{"eventernote:latest", "eventernote:week", "eventernote:archive"} {
		require.Equal(t, codes.InvalidArgument, status.Code(toggle(admin, source, true)))
	}
	require.Equal(t, codes.PermissionDenied, status.Code(toggle(member, "eventernote:28", true)))
	require.NoError(t, toggle(admin, "eventernote:28", true))
	require.NoError(t, toggle(admin, "eventernote:28", false))
	run := func(contents string, want string) {
		t.Helper()
		require.NoError(t, os.WriteFile(file, []byte(contents), 0600))
		require.NoError(t, toggle(admin, "calendar", false))
		require.NoError(t, toggle(admin, "calendar", true))
		job, cancel := context.WithCancel(ctx)
		done := make(chan struct{})
		go func() { defer close(done); schedule.RunFeeds(job, s.Store) }()
		defer func() { cancel(); <-done }()
		require.Eventually(t, func() bool {
			list, err := s.ListScheduleFeeds(member, &apipb.ListScheduleFeedsRequest{Parent: space.Name})
			if err != nil {
				return false
			}
			for _, f := range list.Feeds {
				if f.Source == "calendar" {
					return f.Status == want
				}
			}
			return false
		}, 5*time.Second, 20*time.Millisecond)
	}
	first := time.Now().UTC().Add(72 * time.Hour).Truncate(time.Second)
	event := func(start time.Time) string {
		return "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:tour-1\r\nSUMMARY:Live\r\nLOCATION:Main hall\r\nX-ARTISTS:Nova,Luna\r\nDTSTART:" + start.Format("20060102T150405Z") + "\r\nDTEND:" + start.Add(time.Hour).Format("20060102T150405Z") + "\r\nEND:VEVENT\r\nEND:VCALENDAR"
	}
	current := func() *apipb.ScheduleEvent {
		t.Helper()
		list, err := s.ListScheduleEvents(member, &apipb.ListScheduleEventsRequest{Parent: space.Name, StartTime: first.Add(-time.Hour).Format(time.RFC3339), EndTime: first.Add(48 * time.Hour).Format(time.RFC3339)})
		require.NoError(t, err)
		require.Len(t, list.Events, 1)
		return list.Events[0]
	}
	run(event(first), "OK")
	run(event(first), "OK")
	catalog, err := s.ListScheduleCatalog(member, &apipb.ListScheduleCatalogRequest{Parent: space.Name})
	require.NoError(t, err)
	require.Zero(t, catalog.Total, "operator files must never leak to the instance catalog")
	e := current()
	require.EqualValues(t, 1, e.Version)
	require.Equal(t, "UTC", e.TimeZone)
	// A worker finishing an old request after a pause cannot restore publication.
	due, err := s.Store.ScheduleFeeds(ctx, 0, first.Unix())
	require.NoError(t, err)
	require.Len(t, due, 1)
	require.NoError(t, toggle(admin, "calendar", false))
	require.NoError(t, s.Store.ApplyScheduleFeed(ctx, due[0], nil))
	paused, err := s.Store.ScheduleFeeds(ctx, due[0].SpaceID, 0)
	require.NoError(t, err)
	require.Len(t, paused, 2)
	for _, f := range paused {
		require.False(t, f.Enabled)
		require.Equal(t, "PAUSED", f.Status)
	}
	notices, err := s.Store.ListScheduleNotices(ctx, fan.ID, first.Unix())
	require.NoError(t, err)
	require.Len(t, notices, 1)
	require.Equal(t, "NEW", notices[0].Kind)
	require.Zero(t, e.ReminderMinutes)
	_, err = s.SetScheduleReminder(member, &apipb.SetScheduleReminderRequest{Parent: space.Name, Uid: e.Uid, Version: e.Version, Minutes: 60})
	require.NoError(t, err)
	e.Description = strings.Replace(e.Description, "\n\n", "\nmeet: west gate\n\n", 1)
	_, err = s.UpdateScheduleEvent(admin, &apipb.UpdateScheduleEventRequest{Parent: space.Name, Uid: e.Uid, Action: "EDIT", Version: e.Version, Event: e})
	require.NoError(t, err)
	run("broken", "ERROR")
	// A missing item must not cancel the published event or lose its binding.
	run("BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:other\nSUMMARY:Festival\nDTSTART;VALUE=DATE:"+first.Format("20060102")+"\nEND:VEVENT\nEND:VCALENDAR", "OK")
	require.EqualValues(t, 2, current().Version)
	later := first.Add(24 * time.Hour)
	run(event(later), "OK")
	updated := current()
	require.Equal(t, e.Uid, updated.Uid)
	require.Equal(t, later.Format(time.RFC3339), updated.StartTime)
	require.Contains(t, updated.Description, "meet: west gate")
	require.EqualValues(t, 3, updated.Version)
	notices, err = s.Store.ListScheduleNotices(ctx, fan.ID, later.Unix())
	require.NoError(t, err)
	require.Len(t, notices, 2)
	require.Equal(t, later.Unix()-3600, notices[0].Due)
	run("BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:tour-1\nSTATUS:CANCELLED\nEND:VEVENT\nEND:VCALENDAR", "OK")
	notices, err = s.Store.ListScheduleNotices(ctx, fan.ID, later.Unix())
	require.NoError(t, err)
	require.Len(t, notices, 1)
	require.Equal(t, "CANCELLED", notices[0].Kind)
	require.NoError(t, toggle(admin, "calendar", false))
}
