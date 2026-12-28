package test

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/usememos/memos/core/schedule"
	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func TestScheduleCatalogDiscussionIsolation(t *testing.T) {
	ctx := t.Context()
	ts := NewTestService(t)
	defer ts.Cleanup()
	owner, err := ts.CreateRegularUser(ctx, "catalog-host")
	require.NoError(t, err)
	member, err := ts.CreateRegularUser(ctx, "catalog-fan")
	require.NoError(t, err)
	host := ts.CreateUserContext(ctx, owner.ID)
	fan := ts.CreateUserContext(ctx, member.ID)
	show := schedule.CatalogDiscussionTag("show", "eventernote:/events/12")
	artist := schedule.CatalogDiscussionTag("artist", "eventernote:28")
	for _, uid := range []string{"festival-a", "festival-b"} {
		space, err := ts.Store.CreateSpace(ctx, &store.Space{UID: uid, Title: uid}, owner.ID)
		require.NoError(t, err)
		name := "spaces/" + uid
		author := host
		if uid == "festival-a" {
			_, err = ts.InviteAndAcceptSpaceMember(ctx, &store.SpaceMember{SpaceID: space.ID, UserID: member.ID, Role: store.SpaceMemberRoleUser}, owner.ID)
			require.NoError(t, err)
			author = fan
		}
		for _, tag := range []string{show, artist} {
			_, err = ts.Service.CreateMemo(author, &apipb.CreateMemoRequest{Memo: &apipb.Memo{Content: "#" + tag + "\n\nMeet at " + uid, Visibility: apipb.Visibility_SPACE, Space: &name}})
			require.NoError(t, err)
		}
		filter := fmt.Sprintf(`(space == %q) && (parent == null) && (visibility in ["SPACE"]) && (tag in [%q])`, name, show)
		page, err := ts.Service.ListMemos(host, &apipb.ListMemosRequest{Filter: filter})
		require.NoError(t, err)
		require.Len(t, page.Memos, 1)
		require.Equal(t, "#"+show+"\n\nMeet at "+uid, page.Memos[0].Content)
		combined := fmt.Sprintf(`(space == %q) && (parent == null) && (visibility in ["SPACE"]) && (tag in [%q,%q])`, name, artist, show)
		feed, err := ts.Service.ListMemos(host, &apipb.ListMemosRequest{Filter: combined})
		require.NoError(t, err)
		require.Len(t, feed.Memos, 2)
		if uid == "festival-b" {
			_, err = ts.Service.ListMemos(fan, &apipb.ListMemosRequest{Filter: filter})
			require.Equal(t, codes.NotFound, status.Code(err))
		}
	}
}
