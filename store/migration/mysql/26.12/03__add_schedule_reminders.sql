CREATE TABLE schedule_reminder (
  event_uid VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id INTEGER NOT NULL,
  space_id INTEGER NOT NULL,
  minutes INTEGER NOT NULL,
  PRIMARY KEY (event_uid, user_id),
  FOREIGN KEY (event_uid) REFERENCES schedule_event(uid) ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_reminder_member ON schedule_reminder(space_id, user_id);

CREATE TABLE schedule_notice (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  event_uid VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  kind VARCHAR(16) NOT NULL,
  start_ts BIGINT NOT NULL,
  due_ts BIGINT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  push_after BIGINT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  UNIQUE (event_uid, user_id, version, kind, start_ts),
  FOREIGN KEY (event_uid, user_id) REFERENCES schedule_reminder(event_uid, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_notice_user ON schedule_notice(user_id, due_ts);
CREATE INDEX idx_schedule_notice_push ON schedule_notice(push_after, user_id);

CREATE TABLE schedule_push (
  user_id INTEGER NOT NULL PRIMARY KEY,
  endpoint TEXT NOT NULL,
  endpoint_hash VARCHAR(64) NOT NULL UNIQUE,
  auth_secret VARCHAR(128) NOT NULL,
  p256dh VARCHAR(128) NOT NULL,
  enabled_ts BIGINT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES `user`(id) ON DELETE CASCADE
);
