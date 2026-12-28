package schedule

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/pkg/errors"
	"golang.org/x/net/html"
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/unicode/norm"
)

// Sources returns the complete allowlist. No member-supplied URLs are fetched.
func Sources() []string {
	names := []string{"comiket", "nana", "lovelive"}
	if os.Getenv("MEMOS_SCHEDULE_ICS") != "" {
		names = append(names, "calendar")
	}
	return names
}

const (
	comicHome = "https://www.comiket.co.jp/"
	loveHome  = "https://www.lovelive-anime.jp/"
	nanaPage  = "https://www.mizukinana.jp/schedule/"
	dreamPage = loveHome + "musical/live/live_detail.php?p=dreamlive"
)

// Listing is an official entry and its most recent binding to a Space event.
// A day without a confirmed start remains in the feed only.
type Listing struct {
	Lineup                                                []Performer       `json:",omitempty"`
	Discovered                                            int64             `json:",omitempty"`
	Observed                                              int64             `json:",omitempty"`
	PerformerIDs                                          map[string]string `json:",omitempty"`
	VenueID                                               string            `json:",omitempty"`
	Artist                                                string
	PartialStart                                          int64
	NeedsCheck                                            bool
	Key, Title, Day, URL, Venue, Cast, Doors, Kind, Notes string
	Start, End                                            int64
	UID, Status, Zone                                     string
	Cancelled                                             bool
}

type pageReader func(context.Context, string) (*html.Node, error)

type missingPage struct{}

func (missingPage) Error() string { return "page not found" }

type sourceDenied struct{}

func (sourceDenied) Error() string { return "source refused access" }

func readPage(ctx context.Context, address string) (*html.Node, error) {
	client := http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MemosSchedule/1.0 (public event listings)")
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusForbidden || res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusTooManyRequests {
		return nil, sourceDenied{}
	}
	if res.StatusCode == http.StatusNotFound {
		return nil, missingPage{}
	}
	if res.StatusCode != http.StatusOK {
		return nil, errors.Errorf("official page unavailable: %d", res.StatusCode)
	}
	const limit = 2 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(data) > limit {
		return nil, errors.New("invalid source length")
	}
	if bytes.Contains(data, []byte{0x1b, '$'}) {
		data, err = japanese.ISO2022JP.NewDecoder().Bytes(data)
		if err != nil {
			return nil, err
		}
	}
	return html.Parse(bytes.NewReader(data))
}

func pageText(node *html.Node) string {
	var b strings.Builder
	var visit func(*html.Node)
	visit = func(n *html.Node) {
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
			return
		}
		if n.Type == html.ElementNode && (n.Data == "script" || n.Data == "style" || n.Data == "noscript") {
			return
		}
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			visit(child)
		}
	}
	visit(node)
	return strings.Join(strings.Fields(b.String()), " ")
}
func compact(node *html.Node) string {
	return strings.Join(strings.Fields(norm.NFKC.String(pageText(node))), "")
}

func attr(node *html.Node, key string) string {
	for _, a := range node.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

func localDay(y, m, d string) string {
	return y + "-" + pad(m) + "-" + pad(d)
}
func pad(n string) string {
	if len(n) == 1 {
		return "0" + n
	}
	return n
}
func jst(day, clock string) int64 {
	h, m, ok := strings.Cut(clock, ":")
	if !ok {
		return 0
	}
	t, err := time.Parse(time.RFC3339, day+"T"+pad(h)+":"+m+":00+09:00")
	if err != nil {
		return 0
	}
	return t.Unix()
}

func loadComiket(ctx context.Context, read pageReader) ([]Listing, error) {
	home, err := read(ctx, comicHome)
	if err != nil {
		return nil, err
	}
	ranges := regexp.MustCompile(`コミックマーケット([0-9]{2,3})は、東京ビッグサイト(?:全館)?にて([0-9]{4})年([0-9]{1,2})月([0-9]{1,2})日[~〜]([0-9]{1,2})日の[0-9]日間開催`)
	hours := regexp.MustCompile(`出展サークル([0-9]{1,2}:[0-9]{2})[~〜]([0-9]{1,2}:[0-9]{2})`)
	var result []Listing
	for _, group := range ranges.FindAllStringSubmatch(compact(home), 4) {
		edition := "C" + group[1]
		first, _ := strconv.Atoi(group[4])
		last, _ := strconv.Atoi(group[5])
		if first > last || last-first > 4 {
			continue
		}
		url := comicHome + "info-a/" + edition + "/" + edition + "Info.html"
		var clock []string
		if detail, err := read(ctx, url); err == nil {
			body := compact(detail)
			if strings.Contains(body, "コミックマーケット"+group[1]) && strings.Contains(body, group[2]+"年"+group[3]+"月"+group[4]+"日") {
				clock = hours.FindStringSubmatch(body)
			}
		} else if errors.As(err, new(sourceDenied)) {
			return nil, err
		}
		for d := first; d <= last; d++ {
			day := localDay(group[2], group[3], strconv.Itoa(d))
			number := strconv.Itoa(d - first + 1)
			item := Listing{Key: edition + "/" + number, Title: "Comiket " + group[1] + " · Day " + number, Day: day, URL: comicHome, Venue: "東京ビッグサイト", Kind: "convention", Notes: "同人社团展区 · Circle area"}
			if clock != nil {
				item.URL = url
				item.Start = jst(day, clock[1])
				item.End = jst(day, clock[2])
			}
			result = append(result, item)
		}
	}
	return result, nil
}

func loadNana(ctx context.Context, read pageReader) ([]Listing, error) {
	doc, err := read(ctx, nanaPage)
	if err != nil {
		return nil, err
	}
	var result []Listing
	for n := range doc.Descendants() {
		if n.Data != "section" || attr(n, "class") != "scheduleBox" {
			continue
		}
		var day string
		live := false
		for child := range n.Descendants() {
			switch child.Data {
			case "div":
				if attr(child, "class") == "sday" {
					day = strings.ReplaceAll(pageText(child), ".", "-")
				}
			case "dt":
				live = slices.Contains([]string{"LIVE", "EVENT", "FANCLUB"}, pageText(child))
			case "a":
				if !live || day == "" {
					continue
				}
				title := pageText(child)
				if strings.Contains(title, "中止") || strings.Contains(title, "延期") || strings.Contains(title, "グッズ") || strings.Contains(title, "受付") || strings.Contains(title, "販売") {
					continue
				}
				result = append(result, Listing{Key: day + "/" + title, Day: day, Kind: "concert", Cast: "水樹奈々", URL: nanaPage, Title: title})
			}
		}
	}
	return result, nil
}

func loadLoveLive(ctx context.Context, read pageReader) ([]Listing, error) {
	pages := []string{dreamPage}
	valid := regexp.MustCompile(`^https://www\.lovelive-anime\.jp/[a-z0-9_-]+/live/live_detail\.php\?(?:p|_id)=[A-Za-z0-9_-]+$`)
	home, err := read(ctx, loveHome)
	if errors.As(err, new(sourceDenied)) {
		return nil, err
	}
	if err == nil {
		for a := range home.Descendants() {
			if a.Data != "a" {
				continue
			}
			link := attr(a, "href")
			if strings.HasPrefix(link, "/") {
				link = loveHome + link[1:]
			}
			if valid.MatchString(link) && !slices.Contains(pages, link) {
				pages = append(pages, link)
			}
			if len(pages) >= 10 {
				break
			}
		}
	}
	var result []Listing
	for _, link := range pages {
		doc, err := read(ctx, link)
		if errors.As(err, new(sourceDenied)) {
			return nil, err
		}
		if err != nil {
			continue
		}
		result = append(result, parseShows(doc, link)...)
	}
	return result, nil
}

func parseShows(doc *html.Node, link string) []Listing {
	var title string
	for n := range doc.Descendants() {
		if n.Data == "title" {
			title, _, _ = strings.Cut(pageText(n), " | ")
			break
		}
	}
	if title == "" {
		return nil
	}
	block := regexp.MustCompile(`【日程】([^【]{1,650})【会場】([^【※]{1,120})【([^】]+)】([^【※]{0,500})`)
	tokens := regexp.MustCompile(`([0-9]{4})年([0-9]{1,2})月([0-9]{1,2})日|([0-9]{1,2}:[0-9]{2})開場/([0-9]{1,2}:[0-9]{2})開演`)
	var result []Listing
	for _, g := range block.FindAllStringSubmatch(compact(doc), 24) {
		cast := "ラブライブ！"
		if g[3] == "出演" && g[4] != "" {
			cast += "、" + g[4]
		}
		if strings.Contains(title, "Liella!") {
			cast += "、Liella!"
		}
		var day string
		slot := 0
		for _, token := range tokens.FindAllStringSubmatch(g[1], -1) {
			if token[1] != "" {
				day = localDay(token[1], token[2], token[3])
				slot = 0
				continue
			}
			if day == "" {
				continue
			}
			slot++
			start := jst(day, token[5])
			if start == 0 || jst(day, token[4]) <= 0 || jst(day, token[4]) > start {
				continue
			}
			item := Listing{Key: link + "#" + day + "/" + strconv.Itoa(slot), Title: title, Day: day, Start: start, End: start + 7200, Cast: cast, Venue: g[2], Kind: "concert", URL: link, Doors: token[4] + " JST", Notes: "预计结束时间 · Estimated end (+2h)"}
			if strings.Contains(g[1], "中止") || strings.Contains(g[1], "延期") {
				item.Start = 0
				item.End = 0
			}
			if strings.HasSuffix(g[1], "公演中止") && len(tokens.FindAllStringSubmatch(g[1], -1)) == 2 {
				item.Cancelled = true
			}
			result = append(result, item)
		}
	}
	return result
}

func loadOfficial(ctx context.Context, source string, read pageReader) ([]Listing, error) {
	var items []Listing
	var err error
	switch source {
	case "calendar":
		items, err = calendarFile(os.Getenv("MEMOS_SCHEDULE_ICS"))
	case "comiket":
		items, err = loadComiket(ctx, read)
	case "lovelive":
		items, err = loadLoveLive(ctx, read)
	case "nana":
		items, err = loadNana(ctx, read)
	default:
		if id := EventernoteID(source); id != "" {
			items, err = loadEventernote(ctx, id, read)
		}
	}
	if err != nil {
		return nil, err
	}
	if len(items) == 0 || len(items) > 300 {
		return nil, errors.New("no reliable schedule received")
	}
	keys := map[string]bool{}
	for _, item := range items {
		if _, err := time.Parse(time.DateOnly, item.Day); (err != nil && !item.Cancelled) || keys[item.Key] || (item.Title == "" && !item.Cancelled) || strings.IndexFunc(item.Title, unicode.IsControl) >= 0 || item.Start > 0 && item.End <= item.Start {
			return nil, errors.New("ambiguous schedule")
		}
		keys[item.Key] = true
	}
	return items, nil
}
