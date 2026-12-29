package schedule

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"github.com/usememos/memos/store"
)

func TestFanActivityWindow(t *testing.T) {
	post := store.FanActivitySource{MemoID: 10, Meeting: 9600, Created: 1000, ApplicantID: 9, Applicant: "fan", Host: "host", Decision: "APPROVED", ChangedNS: 5000 * int64(time.Second)}
	list := func(now int64) []FanActivity { return buildFanActivity([]store.FanActivitySource{post}, nil, now) }
	require.Len(t, list(5999), 1)
	require.Len(t, list(6000), 2)
	require.Equal(t, "MEETUP", list(6000)[1].Kind)
	require.Len(t, list(9600), 1)
	post.Hosting = true
	require.Empty(t, list(5999))
	other := post
	other.ApplicantID++
	require.Len(t, buildFanActivity([]store.FanActivitySource{post, other}, nil, 6000), 1)
	require.Empty(t, list(9600))
	post.Decision = "PENDING"
	require.Equal(t, "REQUEST", list(9599)[0].Kind)
	require.Empty(t, list(9600))
	post.Decision = ""
	for _, tag := range []string{"推し友/思い出写真", "同好/返图", "Fans/Photos"} {
		post.Header = "#catalog/show/demo\n\n`東京公演`\n\n#" + tag + "\n\n本文"
		item := list(6000)
		require.Len(t, item, 1)
		require.Equal(t, "東京公演", item[0].Title)
		require.Equal(t, "PHOTO", item[0].Kind)
		require.Empty(t, list(post.Created+activityWindow+1))
	}
	post.Header = "Quoted\n" + post.Header
	require.Empty(t, list(6000))
}
