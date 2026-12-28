package schedule

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"golang.org/x/net/html"
)

func TestOfficialSourcesLive(t *testing.T) {
	if os.Getenv("MEMOS_TEST_OFFICIAL") != "1" {
		t.Skip("external source check")
	}
	for _, name := range Sources() {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 100*time.Second)
			defer cancel()
			items, err := loadOfficial(ctx, name, func(c context.Context, url string) (*html.Node, error) {
				doc, e := readPage(c, url)
				if e != nil {
					t.Logf("%s: %v", url, e)
				} else if name == "lovelive" {
					body := compact(doc)
					t.Logf("%s bytes=%d dates=%t", url, len(body), strings.Contains(body, "【日程】"))
				}
				return doc, e
			})
			require.NoError(t, err)
			timed := 0
			for _, item := range items {
				if item.Start > 0 {
					timed++
				}
			}
			t.Logf("%s: %d entries, %d timed, first %s %s", name, len(items), timed, items[0].Day, items[0].Title)
		})
	}
}

func TestCalendarFileSafety(t *testing.T) {
	raw := "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:123\nSUMMARY:Private\nclass:private\nEND:VEVENT\nBEGIN:VEVENT\nUID:124\nSUMMARY:Test\n event\nDTSTART;TZID=Asia/Tokyo:20301224T150000\nDTEND;TZID=Asia/Tokyo:20301224T160000\nURL:javascript:alert(1)\nEND:VEVENT\nEND:VCALENDAR"
	list, err := parseCalendar(raw)
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Empty(t, list[0].URL)
	require.Equal(t, "Testevent", list[0].Title)
	require.Equal(t, "Asia/Tokyo", list[0].Zone)
	require.Equal(t, jst("2030-12-24", "15:00"), list[0].Start)
	_, err = parseCalendar(strings.Replace(raw, "UID:124", "UID:124\nRRULE:FREQ=WEEKLY", 1))
	require.Error(t, err)
	_, err = parseCalendar(strings.TrimSuffix(raw, "END:VCALENDAR"))
	require.Error(t, err)
}

func TestBlockedSourceStopsFetching(t *testing.T) {
	count := 0
	_, err := loadOfficial(t.Context(), "lovelive", func(context.Context, string) (*html.Node, error) { count++; return nil, sourceDenied{} })
	require.ErrorAs(t, err, new(sourceDenied))
	require.Equal(t, 1, count)
	_, err = loadOfficial(t.Context(), "comiket", func(_ context.Context, url string) (*html.Node, error) {
		if url == comicHome {
			return html.Parse(strings.NewReader("コミックマーケット123は、東京ビッグサイトにて2030年8月9日～10日の2日間開催"))
		}
		return nil, sourceDenied{}
	})
	require.ErrorAs(t, err, new(sourceDenied))
}

func TestOfficialListings(t *testing.T) {
	comic := "コミックマーケット１２３は、東京ビッグサイトにて2030年8月9日～10日の２日間開催です"
	pages := map[string]string{comicHome: comic, nanaPage: `<section class="scheduleBox"><div class="sday">2030.08.09</div><dl><dt>FANCLUB</dt><dd><a>Live</a></dd><dt>FANCLUB</dt><dd><a>グッズ販売</a></dd></dl></section>`,
		dreamPage: "<title>Stage | Site</title>【日程】2030年8月9日(金)12:00開場／13:00開演 16:00開場／17:00開演【会場】A【出演】Nova、Luna【料金】123"}
	read := func(_ context.Context, url string) (*html.Node, error) {
		return html.Parse(strings.NewReader(pages[url]))
	}
	days, err := loadOfficial(t.Context(), "comiket", read)
	require.NoError(t, err)
	require.Len(t, days, 2)
	require.Zero(t, days[0].Start)
	pages[comicHome+"info-a/C123/C123Info.html"] = "コミックマーケット123 2030年8月9日 出展サークル10:30～16:00 企業ブース10:30～17:00"
	timed, err := loadOfficial(t.Context(), "comiket", read)
	require.NoError(t, err)
	require.Equal(t, jst("2030-08-10", "16:00"), timed[1].End)
	shows, err := loadOfficial(t.Context(), "lovelive", read)
	require.NoError(t, err)
	require.Len(t, shows, 2)
	require.Equal(t, jst("2030-08-09", "17:00"), shows[1].Start)
	require.Contains(t, shows[0].Cast, "Nova")
	nana, err := loadOfficial(t.Context(), "nana", read)
	require.NoError(t, err)
	require.Len(t, nana, 1)
	require.Zero(t, nana[0].Start)
	pages[comicHome] = "maintenance"
	_, err = loadOfficial(t.Context(), "comiket", read)
	require.Error(t, err)
}
