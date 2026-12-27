CREATE TABLE schedule_event (
  uid VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  space_id INTEGER NOT NULL,
  creator_id INTEGER NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  location VARCHAR(300) NOT NULL,
  start_ts BIGINT NOT NULL,
  end_ts BIGINT NOT NULL,
  last_end_ts BIGINT NOT NULL,
  time_zone VARCHAR(100) NOT NULL,
  weekly_count INTEGER NOT NULL,
  state VARCHAR(16) NOT NULL,
  version INTEGER NOT NULL,
  review_note TEXT NOT NULL,
  FOREIGN KEY (space_id) REFERENCES `space`(id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_space_state_time ON schedule_event(space_id, state, start_ts);
