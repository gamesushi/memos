package schedule

import (
	"context"
	"regexp"
	"strconv"
	"time"

	"github.com/usememos/memos/store"
)

const activityWindow = 30 * 24 * 60 * 60
const meetupLead = 60 * 60

// Only the event title in the public header may appear in the inbox. Never use
// the post body as a fallback, even for a malformed or edited invitation.
var activityHeader = regexp.MustCompile("^#(?:event|catalog)/[^\\s]+\n\n`([^`\n]+)`\n\n#([^\\s]+)(?:\n\n|$)")

// FanActivity describes one visible, delivered entry in a member's inbox.
type FanActivity struct {
	Receipt                                           store.FanActivityReceipt
	Kind, MemoUID, SpaceUID, SpaceTitle, Actor, Title string
	Start, Due                                        int64
	Read                                              bool
}

// ListFanActivity derives messages from the current decision, so a stale request
// cannot survive a withdrawal, approval, or loss of group access.
func ListFanActivity(ctx context.Context, s *store.Store, viewer int32, now int64) ([]FanActivity, error) {
	sources, seen, err := s.FanActivitySources(ctx, viewer, now-activityWindow, now)
	if err != nil {
		return nil, err
	}
	return buildFanActivity(sources, seen, now), nil
}

func buildFanActivity(sources []store.FanActivitySource, seen map[string]bool, now int64) []FanActivity {
	var result []FanActivity
	reminded := map[int32]bool{}
	for _, p := range sources {
		header := activityHeader.FindStringSubmatch(p.Header)
		title := ""
		if header != nil {
			title = header[1]
		}
		key := strconv.Itoa(int(p.MemoID))
		change := key + "-" + strconv.Itoa(int(p.ApplicantID)) + "-" + strconv.FormatInt(p.ChangedNS, 10)
		add := func(kind, id, actor string, due, start, expiry int64) {
			if due > now || expiry < now {
				return
			}
			id = "fan-" + kind + "-" + id
			result = append(result, FanActivity{
				Receipt: store.FanActivityReceipt{ID: id, SpaceID: p.SpaceID, Expires: expiry},
				Kind:    kind, MemoUID: p.MemoUID, SpaceUID: p.SpaceUID, SpaceTitle: p.SpaceTitle, Actor: actor, Title: title, Due: due, Start: start, Read: seen[id],
			})
		}
		if p.Decision == "" {
			if header != nil && (header[2] == "推し友/思い出写真" || header[2] == "同好/返图" || header[2] == "Fans/Photos") {
				add("PHOTO", key, p.Host, p.Created, p.Created, p.Created+activityWindow)
			}
			continue
		}
		changed := p.ChangedNS / int64(time.Second)
		if changed == 0 {
			changed = p.Created
		}
		if p.Hosting && p.Decision == "PENDING" && now < p.Meeting {
			add("REQUEST", change, p.Applicant, changed, p.Meeting, p.Meeting)
		}
		if !p.Hosting && (p.Decision == "APPROVED" || p.Decision == "DECLINED") {
			add(p.Decision, change, p.Host, changed, p.Meeting, p.Meeting+activityWindow)
		}
		if p.Decision != "APPROVED" || now >= p.Meeting || now < p.Meeting-meetupLead {
			continue
		}
		if p.Hosting {
			if !reminded[p.MemoID] {
				add("MEETUP", key, "", max(p.Meeting-meetupLead, p.Created), p.Meeting, p.Meeting)
				reminded[p.MemoID] = true
			}
		} else {
			add("MEETUP", change, p.Host, max(p.Meeting-meetupLead, changed), p.Meeting, p.Meeting)
		}
	}
	return result
}
