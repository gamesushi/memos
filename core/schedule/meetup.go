package schedule

import (
	"errors"
	"github.com/usememos/memos/store"
)

// ErrMeetupForbidden indicates an action reserved for a different member.
var ErrMeetupForbidden = errors.New("meetup action forbidden")

// ErrMeetupState means the deadline or application no longer allows this change.
var ErrMeetupState = errors.New("meetup action unavailable")

// MeetupTransition checks the latest state inside the store transaction.
// Applicants can withdraw after closure. A host may review outstanding requests
// while closed, but cannot admit anyone at or after the meeting time.
func MeetupTransition(m *store.FanMeetup, viewer int32, action, target string, now int64) (*store.FanMeetupChange, error) {
	host := m.HostID == viewer
	var self string
	var applicant *store.FanApplication
	for i, a := range m.Applications {
		if a.UserID == viewer {
			self = a.Decision
		}
		if a.Username == target {
			applicant = &m.Applications[i]
		}
	}
	switch action {
	case "APPLY", "WITHDRAW":
		if host || target != "" {
			return nil, ErrMeetupForbidden
		}
		if action == "WITHDRAW" {
			if self != "PENDING" && self != "APPROVED" {
				return nil, ErrMeetupState
			}
			return &store.FanMeetupChange{UserID: viewer}, nil
		}
		if m.Closed || now >= m.Meeting || self != "" {
			return nil, ErrMeetupState
		}
		return &store.FanMeetupChange{UserID: viewer, Decision: "PENDING"}, nil
	case "CLOSE", "REOPEN":
		if !host || target != "" {
			return nil, ErrMeetupForbidden
		}
		if now >= m.Meeting {
			return nil, ErrMeetupState
		}
		closed := action == "CLOSE"
		return &store.FanMeetupChange{Closed: &closed}, nil
	case "APPROVE", "DECLINE":
		if !host {
			return nil, ErrMeetupForbidden
		}
		if applicant == nil || applicant.Decision != "PENDING" || now >= m.Meeting {
			return nil, ErrMeetupState
		}
		decision := "DECLINED"
		if action == "APPROVE" {
			decision = "APPROVED"
		}
		return &store.FanMeetupChange{UserID: applicant.UserID, Decision: decision}, nil
	}
	return nil, ErrMeetupState
}
