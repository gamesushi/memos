CREATE TABLE schedule_archive_event (
  event_key VARCHAR(32) NOT NULL PRIMARY KEY,
  event_day VARCHAR(10) NOT NULL,
  start_ts BIGINT NOT NULL,
  observed_ts BIGINT NOT NULL,
  search_text TEXT NOT NULL,
  payload MEDIUMTEXT NOT NULL
);

CREATE INDEX idx_schedule_archive_day ON schedule_archive_event(event_day, start_ts, event_key);

CREATE TABLE schedule_archive_credit (
  event_key VARCHAR(32) NOT NULL,
  profile_key VARCHAR(64) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  display_name TEXT NOT NULL,
  search_name TEXT NOT NULL,
  PRIMARY KEY (event_key, profile_key),
  FOREIGN KEY (event_key) REFERENCES schedule_archive_event(event_key) ON DELETE CASCADE
);

CREATE INDEX idx_archive_credit_profile ON schedule_archive_credit(kind, profile_key, event_key);
