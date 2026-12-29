package schedule

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

func TestMeetupDeadline(t *testing.T) {
	m := &store.FanMeetup{HostID: 1, Meeting: 50, Applications: []store.FanApplication{{UserID: 2, Username: "fan", Decision: "PENDING"}}}
	for _, action := range []string{"APPLY", "APPROVE", "REOPEN"} {
		id := int32(1)
		target := ""
		if action == "APPLY" {
			id = 3
		}
		if action == "APPROVE" {
			target = "fan"
		}
		_, err := MeetupTransition(m, id, action, target, 50)
		require.ErrorIs(t, err, ErrMeetupState)
	}
	_, err := MeetupTransition(m, 2, "WITHDRAW", "", 51)
	require.NoError(t, err)
}
