package schedule

import (
	"context"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"golang.org/x/net/html"

	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

func archiveFixture(day string, page, total int) (*html.Node, error) {
	var b strings.Builder
	b.WriteString(`<p class="t2">` + strconv.Itoa(total) + `件のイベントが見つかりました。</p><div class="pagination"><li class=active><span>` + strconv.Itoa(page) + `</span></li>`)
	if page*30 < total {
		b.WriteString(`<li class=next><a href="` + archivePath(archivePosition{day, page + 1}) + `">&gt;</a></li>`)
	}
	b.WriteString(`</div><div class="gb_event_list"><ul>`)
	for i := (page-1)*30 + 1; i <= min(page*30, total); i++ {
		b.WriteString(`<li class="clearfix"><div class="date">` + day + `</div><h4><a href="/events/` + strings.ReplaceAll(day, "-", "") + strconv.Itoa(i) + `">Hall 100%</a></h4><a href="/places/12">Main</a><span class="s">開場 - 開演 16:00 終演 18:00</span><a href="/actors/Moon/43">Moon</a><a href="/users/abc">visitor</a></li>`)
	}
	b.WriteString("</ul></div>")
	return html.Parse(strings.NewReader(b.String()))
}

func TestArchiveResumeAndSearch(t *testing.T) {
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "on")
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	group, admin := discoverySpace(t, s, "archive-members")
	now := time.Date(2030, 4, 2, 3, 0, 0, 0, time.UTC)
	run := func(day string, page, total int) {
		t.Helper()
		called := false
		read := func(_ context.Context, url string) (*html.Node, error) {
			called = true
			require.Equal(t, eventernoteSite+archivePath(archivePosition{day, page}), url)
			return archiveFixture(day, page, total)
		}
		require.NoError(t, syncArchive(ctx, s, map[string]cachedListings{}, read, now))
		require.True(t, called)
		called = false
		require.NoError(t, syncArchive(ctx, s, map[string]cachedListings{}, read, now))
		require.False(t, called)
		now = now.Add(2 * time.Minute)
	}
	run("2030-04-01", 1, 31)
	run("2030-04-02", 1, 1)
	run("2030-04-01", 2, 31)
	search := func(q CatalogQuery) CatalogPage {
		t.Helper()
		p, err := SearchCatalog(ctx, s, group, q, now)
		require.NoError(t, err)
		return p
	}
	p := search(CatalogQuery{View: "HISTORY", Query: "100%", VenueKey: "place:12", ArtistKey: "eventernote:43"})
	require.Equal(t, 31, p.Total)
	require.Equal(t, "2030-03-31", p.Archive.History.Day)
	require.Equal(t, 3, p.Archive.Pages)
	require.Equal(t, 24, p.Next)
	require.Len(t, search(CatalogQuery{View: "HISTORY", Offset: 24}).Events, 7)
	require.Equal(t, 1, search(CatalogQuery{View: "FORWARD"}).Total)
	require.Equal(t, 32, search(CatalogQuery{View: "ALL_ARTISTS"}).Profiles[0].Count)
	require.Equal(t, 1, search(CatalogQuery{View: "ALL_VENUES"}).Total)
	require.Empty(t, search(CatalogQuery{View: "HISTORY", Query: "visitor"}).Events)
	require.Empty(t, search(CatalogQuery{View: "EVENTS"}).Events)
	require.NoError(t, s.PruneCatalogSources(ctx, now.Add(8*24*time.Hour).Unix()))
	require.Equal(t, 31, search(CatalogQuery{View: "HISTORY"}).Total)
	now = now.Add(24 * time.Hour)
	require.Equal(t, 32, search(CatalogQuery{View: "HISTORY"}).Total)
	run("2030-03-31", 1, 0)
	run("2030-04-02", 1, 1)
	require.Equal(t, 32, search(CatalogQuery{View: "HISTORY"}).Total)
	local, err := s.ListScheduleEvents(ctx, store.FindScheduleEvents{ViewerID: admin, SpaceID: group, Start: now.Add(-72 * time.Hour).Unix(), End: now.Unix()})
	require.NoError(t, err)
	require.Empty(t, local)
}

func TestArchiveStatisticsAndTimeline(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	group, _ := discoverySpace(t, s, "archive-stats")
	now := time.Date(2030, 4, 1, 16, 0, 0, 0, time.UTC) // April 2 in Tokyo.
	search := func(q CatalogQuery) CatalogPage {
		t.Helper()
		page, err := SearchCatalog(ctx, s, group, q, now)
		require.NoError(t, err)
		return page
	}
	require.Zero(t, search(CatalogQuery{View: "STATS"}).Stats.Events)
	credit := func(id string) store.ArchiveCredit {
		return store.ArchiveCredit{Key: "eventernote:" + id, Kind: "ARTISTS", Name: "Performer " + id}
	}
	hall := store.ArchiveCredit{Kind: "VENUES", Key: "place:2", Name: "Hall"}
	rows := []store.ArchiveEvent{
		{Key: "/events/1", Day: "2029-12-31", Payload: "{}", Observed: 1, Credits: []store.ArchiveCredit{credit("1"), credit("2"), hall}},
		{Key: "/events/2", Day: "2030-04-01", Payload: "{}", Observed: 1, Credits: []store.ArchiveCredit{credit("1"), credit("2"), credit("3"), credit("4"), credit("5"), credit("6"), credit("7"), hall}},
		{Key: "/events/3", Day: "2030-04-02", Payload: "{}", Observed: 1, Credits: []store.ArchiveCredit{credit("3")}},
	}
	c, ok, err := s.ClaimCatalogSource(ctx, archiveSource, now.Unix())
	require.NoError(t, err)
	require.True(t, ok)
	require.NoError(t, s.SaveCatalogPage(ctx, c, rows))
	stats := search(CatalogQuery{View: "STATS"}).Stats
	require.Equal(t, 3, stats.Events)
	require.Equal(t, 1, stats.Upcoming)
	require.Equal(t, 7, stats.Artists)
	require.Len(t, stats.TopArtists, 5)
	require.Equal(t, 1, stats.Venues)
	require.Equal(t, "2029-12-31", stats.FirstDay)
	require.Equal(t, "2030-04-02", stats.LastDay)
	require.Equal(t, []store.ArchiveYear{{Year: "2030", Count: 2}, {Year: "2029", Count: 1}}, stats.Years)
	artist := search(CatalogQuery{View: "STATS", ArtistKey: credit("1").Key}).Stats
	require.Equal(t, 6, artist.Artists)
	require.Equal(t, 2, artist.Events)
	require.Zero(t, artist.Upcoming)
	require.Equal(t, credit("2").Key, artist.TopArtists[0].Key)
	require.Equal(t, 2, artist.TopArtists[0].Count)
	require.Equal(t, 2, artist.TopVenues[0].Count)
	venue := search(CatalogQuery{View: "STATS", VenueKey: hall.Key}).Stats
	require.Equal(t, 7, venue.Artists)
	require.Equal(t, 2, venue.Events)
	require.Empty(t, venue.TopVenues)
	require.Equal(t, 2, search(CatalogQuery{View: "TIMELINE", Period: "2030"}).Total)
	require.Equal(t, 1, search(CatalogQuery{View: "TIMELINE", Period: "2030", VenueKey: hall.Key}).Total)
	require.Zero(t, search(CatalogQuery{View: "TIMELINE", Period: "2030-04-02", ArtistKey: credit("1").Key}).Total)
	require.Equal(t, 1, search(CatalogQuery{View: "TIMELINE", Period: "2030-04-02"}).Total)
}

func TestArchiveRecovery(t *testing.T) {
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "on")
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	discoverySpace(t, s, "archive-retry")
	now := time.Date(2030, 4, 2, 3, 0, 0, 0, time.UTC)
	read := func(_ context.Context, url string) (*html.Node, error) {
		return html.Parse(strings.NewReader("maintenance"))
	}
	require.NoError(t, syncArchive(ctx, s, map[string]cachedListings{}, read, now))
	c, err := s.CatalogJob(ctx, archiveSource)
	require.NoError(t, err)
	p, err := readProgress(c, now)
	require.NoError(t, err)
	require.Equal(t, "ERROR", c.Status)
	require.Equal(t, "2030-04-01", p.Retries[0].Position.Day)
	require.Equal(t, 0, p.Pages)
	now = now.Add(time.Hour)
	read = func(_ context.Context, url string) (*html.Node, error) { return nil, sourceDenied{} }
	require.NoError(t, syncArchive(ctx, s, map[string]cachedListings{}, read, now))
	blocked, err := s.CatalogJob(ctx, archiveSource)
	require.NoError(t, err)
	require.Equal(t, "BLOCKED", blocked.Status)
	require.Equal(t, now.Add(24*time.Hour).Unix(), blocked.Next)
	p, err = readProgress(blocked, now)
	require.NoError(t, err)
	require.Equal(t, "2030-04-02", p.Upcoming.Day)
	require.Len(t, p.Retries, 1)

	// A new worker with no local cache must honor the same backoff for artist feeds.
	result, err := publicListings(ctx, s, map[string]cachedListings{}, func(context.Context, string) (*html.Node, error) {
		t.Fatal("requested another page during site backoff")
		return nil, nil
	}, "eventernote:42", now.Add(time.Minute))
	require.NoError(t, err)
	require.ErrorAs(t, result.err, new(sourceDenied))
	require.Equal(t, blocked.Next, result.expires.Unix())
}

func TestArchiveAtomicPage(t *testing.T) {
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	now := time.Now().Unix()
	claim := func(ts int64) store.CatalogSource {
		t.Helper()
		c, ok, err := s.ClaimCatalogSource(ctx, archiveSource, ts)
		require.NoError(t, err)
		require.True(t, ok)
		return c
	}
	search := func(key string) int {
		t.Helper()
		p, err := s.SearchArchive(ctx, store.ArchiveQuery{Today: "2030-01-01", Limit: 10, Artist: key})
		require.NoError(t, err)
		return p.Total
	}
	c := claim(now)
	c.Snapshot = "{}"
	artist := store.ArchiveCredit{Kind: "ARTISTS", Key: "eventernote:43", Name: "Moon"}
	row := store.ArchiveEvent{Key: "/events/1", Day: "2029-01-01", Observed: now, Payload: "{}", Credits: []store.ArchiveCredit{artist, artist}}
	require.Error(t, s.SaveCatalogPage(ctx, c, []store.ArchiveEvent{row}))
	saved, err := s.CatalogJob(ctx, archiveSource)
	require.NoError(t, err)
	require.Equal(t, "[]", saved.Snapshot)
	require.Zero(t, search(""))
	next := claim(now + 121)
	row.Credits = row.Credits[:1]
	require.Error(t, s.SaveCatalogPage(ctx, c, []store.ArchiveEvent{row}))
	require.NoError(t, s.SaveCatalogPage(ctx, next, []store.ArchiveEvent{row}))
	require.Equal(t, 1, search(artist.Key))
	updated := row
	updated.Observed++
	updated.Credits = []store.ArchiveCredit{{Kind: "ARTISTS", Key: "eventernote:44", Name: "Sun"}}
	require.NoError(t, s.SaveCatalogPage(ctx, claim(now+122), []store.ArchiveEvent{updated, row}))
	require.Zero(t, search(artist.Key))
	require.Equal(t, 1, search("eventernote:44"))
	require.Equal(t, 1, search(""))
}

func TestArchiveRetryMissingDate(t *testing.T) {
	t.Setenv("MEMOS_EVENTERNOTE_DISCOVERY", "on")
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	discoverySpace(t, s, "archive-missing")
	now := time.Date(2030, 4, 2, 3, 0, 0, 0, time.UTC)
	step := func(day string, missing bool) ArchiveProgress {
		t.Helper()
		called := false
		read := func(_ context.Context, url string) (*html.Node, error) {
			called = true
			require.Equal(t, eventernoteSite+"/events/month/"+day, url)
			if missing {
				return nil, missingPage{}
			}
			return archiveFixture(day, 1, 1)
		}
		require.NoError(t, syncArchive(ctx, s, map[string]cachedListings{}, read, now))
		require.True(t, called)
		c, err := s.CatalogJob(ctx, archiveSource)
		require.NoError(t, err)
		p, err := readProgress(c, now)
		require.NoError(t, err)
		now = now.Add(30 * time.Minute)
		return p
	}
	require.Len(t, step("2030-04-01", true).Retries, 1)
	step("2030-04-02", false)
	step("2030-03-31", false)
	p := step("2030-04-01", true)
	require.Empty(t, p.Retries)
	require.Equal(t, 2, p.Pages)
	require.Equal(t, "2030-03-30", p.History.Day)
	require.Equal(t, "2030-04-03", p.Upcoming.Day)
}

func TestArchiveLive(t *testing.T) {
	if os.Getenv("MEMOS_TEST_ARCHIVE") != "1" {
		t.Skip("external archive check")
	}
	ctx := t.Context()
	s := teststore.NewTestingStore(ctx, t)
	defer s.Close()
	group, _ := discoverySpace(t, s, "archive-live")
	now := time.Now()
	for _, n := range []int{1, 2} {
		if n == 2 {
			time.Sleep(3 * time.Second)
		}
		items, more, err := readArchivePage(ctx, readPage, archivePosition{"2025-12-28", n})
		require.NoError(t, err)
		require.True(t, more)
		records, err := archiveRows(items, now)
		require.NoError(t, err)
		c, ok, err := s.ClaimCatalogSource(ctx, archiveSource, now.Unix())
		require.NoError(t, err)
		require.True(t, ok)
		require.NoError(t, s.SaveCatalogPage(ctx, c, records))
	}
	for _, view := range []string{"HISTORY", "ALL_ARTISTS", "ALL_VENUES"} {
		p, err := SearchCatalog(ctx, s, group, CatalogQuery{View: view}, now)
		require.NoError(t, err)
		require.Positive(t, p.Total)
		t.Logf("%s %d", view, p.Total)
	}
}
