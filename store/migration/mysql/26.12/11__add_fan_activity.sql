ALTER TABLE schedule_application ADD COLUMN changed_ns BIGINT NOT NULL DEFAULT 0;

CREATE INDEX idx_application_viewer ON schedule_application(user_id, decision, space_id);
CREATE INDEX idx_meetup_host ON schedule_meetup(user_id, meeting_ts);

CREATE TABLE schedule_activity_read (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  activity_id VARCHAR(96) NOT NULL,
  expires_ts BIGINT NOT NULL,
  PRIMARY KEY (user_id, space_id, activity_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);
