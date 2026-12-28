CREATE TABLE schedule_feed (
  space_id INTEGER NOT NULL,
  source VARCHAR(32) NOT NULL,
  admin_id INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  checked_ts BIGINT NOT NULL,
  synced_ts BIGINT NOT NULL,
  next_ts BIGINT NOT NULL,
  status VARCHAR(24) NOT NULL,
  snapshot MEDIUMTEXT NOT NULL,
  PRIMARY KEY (space_id, source),
  FOREIGN KEY (space_id) REFERENCES space(id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_feed_due ON schedule_feed(enabled, next_ts);
