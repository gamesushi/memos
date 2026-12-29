package store

import (
	"context"
	"database/sql"
	"time"
)

// FanMeetup holds private coordination data for one fixed Space memo.
type FanMeetup struct {
	UID, Place      string
	SpaceID, HostID int32
	Meeting         int64
	Closed          bool
	Applications    []FanApplication
}

// FanApplication identifies one currently active applicant.
type FanApplication struct {
	UserID             int32
	Username, Decision string
}

func (s *Store) fanUserTable() string {
	if s.profile.Driver == "postgres" {
		return `"user"`
	}
	return "user"
}

// ReserveFanMeetup reserves a fresh memo UID before the outbox receives its public text.
// The private row cannot be read until its host posts to the same group.
func (s *Store) ReserveFanMeetup(ctx context.Context, m FanMeetup) (bool, error) {
	ok := false
	err := s.runSerializable(ctx, func(tx *sql.Tx) error {
		ok = false
		// Discard expired reservations whose outbox post never arrived or was deleted.
		if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_meetup WHERE space_id=? AND user_id=? AND meeting_ts<? AND NOT EXISTS (SELECT 1 FROM memo WHERE memo.uid=schedule_meetup.uid)"), m.SpaceID, m.HostID, time.Now().Unix()); err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, s.scheduleSQL(`INSERT INTO schedule_meetup(uid,space_id,user_id,place,meeting_ts)
 SELECT ?,space_id,user_id,?,? FROM space_member WHERE space_id=? AND user_id=? AND status='ACTIVE' AND role IN ('ADMIN','USER')`), m.UID, m.Place, m.Meeting, m.SpaceID, m.HostID)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		ok = n == 1
		return err
	})
	return ok, err
}

// FanMeetupChange is a single transition validated against the current invitation.
type FanMeetupChange struct {
	Closed   *bool
	UserID   int32
	Decision string
}

// WithFanMeetup reads the active membership, memo and roster in one serializable snapshot.
// The callback may be retried, and should return nil for read-only operations.
func (s *Store) WithFanMeetup(ctx context.Context, spaceID, viewerID int32, uid string, change func(*FanMeetup) (*FanMeetupChange, error)) error {
	return s.runSerializable(ctx, func(tx *sql.Tx) error {
		q := `SELECT f.user_id,f.meeting_ts,f.place,f.closed
 FROM schedule_meetup f JOIN memo p ON p.uid=f.uid AND p.creator_id=f.user_id AND p.space_id=f.space_id
 JOIN space_member h ON h.space_id=f.space_id AND h.user_id=f.user_id AND h.status='ACTIVE'
 JOIN space_member v ON v.space_id=f.space_id AND v.user_id=? AND v.status='ACTIVE' AND v.role IN ('ADMIN','USER')
 WHERE f.space_id=? AND f.uid=? AND p.row_status='NORMAL' AND p.visibility='SPACE'`
		m := &FanMeetup{SpaceID: spaceID, UID: uid}
		var closed int
		if err := tx.QueryRowContext(ctx, s.scheduleSQL(q), viewerID, spaceID, uid).Scan(&m.HostID, &m.Meeting, &m.Place, &closed); err != nil {
			return err
		}
		m.Closed = closed != 0
		q = `SELECT a.user_id,u.username,a.decision FROM schedule_application a
 JOIN space_member v ON v.space_id=a.space_id AND v.user_id=a.user_id AND v.status='ACTIVE'
 JOIN ` + s.fanUserTable() + ` u ON u.id=a.user_id AND u.row_status='NORMAL'
 WHERE a.space_id=? AND a.meetup_uid=? ORDER BY u.username`
		rows, err := tx.QueryContext(ctx, s.scheduleSQL(q), spaceID, uid)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a FanApplication
			if err := rows.Scan(&a.UserID, &a.Username, &a.Decision); err != nil {
				return err
			}
			m.Applications = append(m.Applications, a)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		next, err := change(m)
		if err != nil || next == nil {
			return err
		}
		if next.Closed != nil {
			value := 0
			if *next.Closed {
				value = 1
			}
			_, err = tx.ExecContext(ctx, s.scheduleSQL("UPDATE schedule_meetup SET closed=? WHERE uid=? AND space_id=?"), value, uid, spaceID)
			return err
		}
		if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_application WHERE space_id=? AND meetup_uid=? AND user_id=?"), spaceID, uid, next.UserID); err != nil {
			return err
		}
		if next.Decision != "" {
			_, err = tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_application(space_id,meetup_uid,user_id,decision,changed_ns) VALUES(?,?,?,?,?)"), spaceID, uid, next.UserID, next.Decision, time.Now().UnixNano())
		}
		return err
	})
}

// FanCard lists only explicitly shared artists. Common is relative to the viewer.
type FanCard struct {
	Username, Nickname, Introduction string
	Artists, Common                  []string
	AllowFollow, Following           bool
	Concerts                         []SharedConcert
	ConcertCount                     int32
}

// SetFanCard replaces an opt-in, rejecting stale selections without losing the previous card.
func (s *Store) SetFanCard(ctx context.Context, spaceID, userID int32, intro string, artists []string, allowFollow bool) error {
	return s.runSerializable(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, s.scheduleSQL("DELETE FROM schedule_fan_card WHERE space_id=? AND user_id=?"), spaceID, userID); err != nil {
			return err
		}
		allow := 0
		if allowFollow && len(artists) > 0 {
			allow = 1
		} else if err := s.dropFanFollowers(ctx, tx, spaceID, userID); err != nil {
			return err
		}
		for _, artist := range artists {
			var stored string
			if err := tx.QueryRowContext(ctx, s.scheduleSQL(`SELECT f.artist FROM schedule_follow f
 JOIN space_member m ON m.space_id=f.space_id AND m.user_id=f.user_id AND m.status='ACTIVE'
 WHERE f.space_id=? AND f.user_id=? AND f.artist=?`), spaceID, userID, artist).Scan(&stored); err != nil {
				return err
			}
			if stored != artist {
				return sql.ErrNoRows
			}
			if _, err := tx.ExecContext(ctx, s.scheduleSQL("INSERT INTO schedule_fan_card(space_id,user_id,artist,introduction,allow_follow) VALUES(?,?,?,?,?)"), spaceID, userID, artist, intro, allow); err != nil {
				return err
			}
		}
		return nil
	})
}

// ListFanCards compares the viewer's own follows to public selections in this group only.
func (s *Store) ListFanCards(ctx context.Context, spaceID, viewerID int32) ([]FanCard, []string, error) {
	q := `SELECT u.username,u.nickname,c.introduction,c.artist,c.allow_follow,COALESCE(sub.target_id,0) FROM schedule_fan_card c
 LEFT JOIN schedule_fan_following sub ON sub.space_id=c.space_id AND sub.user_id=? AND sub.target_id=c.user_id AND c.allow_follow=1
 JOIN space_member m ON m.space_id=c.space_id AND m.user_id=c.user_id AND m.status='ACTIVE'
 JOIN space_member v ON v.space_id=c.space_id AND v.user_id=? AND v.status='ACTIVE'
 JOIN schedule_follow f ON f.space_id=c.space_id AND f.user_id=c.user_id AND f.artist=c.artist
 JOIN ` + s.fanUserTable() + ` u ON u.id=c.user_id AND u.row_status='NORMAL'
 WHERE c.space_id=? AND m.role IN ('ADMIN','USER') AND v.role IN ('ADMIN','USER') ORDER BY u.username,c.artist`
	var cards []FanCard
	var follows []string
	err := s.runSerializable(ctx, func(tx *sql.Tx) error {
		cards = nil
		follows = nil
		keys := map[string]bool{}
		rows, err := tx.QueryContext(ctx, s.scheduleSQL(`SELECT artist FROM schedule_follow f JOIN space_member m ON m.space_id=f.space_id AND m.user_id=f.user_id WHERE f.space_id=? AND f.user_id=? AND m.status='ACTIVE' ORDER BY artist`), spaceID, viewerID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var artist string
			if err := rows.Scan(&artist); err != nil {
				return err
			}
			follows = append(follows, artist)
			keys[artistKey(artist)] = true
		}
		if err := rows.Err(); err != nil {
			return err
		}
		rows, err = tx.QueryContext(ctx, s.scheduleSQL(q), viewerID, viewerID, spaceID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var card FanCard
			var artist string
			var allow, target int32
			if err := rows.Scan(&card.Username, &card.Nickname, &card.Introduction, &artist, &allow, &target); err != nil {
				return err
			}
			if len(cards) == 0 || cards[len(cards)-1].Username != card.Username {
				card.AllowFollow = allow == 1
				card.Following = target != 0
				cards = append(cards, card)
			}
			c := &cards[len(cards)-1]
			c.Artists = append(c.Artists, artist)
			if keys[artistKey(artist)] {
				c.Common = append(c.Common, artist)
			}
		}
		if err := rows.Err(); err != nil || len(cards) == 0 {
			return err
		}
		return s.attachSharedConcerts(ctx, tx, spaceID, viewerID, cards)
	})
	return cards, follows, err
}
