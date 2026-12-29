-- system_setting
CREATE TABLE system_setting (
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  UNIQUE(name)
);

-- user
CREATE TABLE user (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  row_status TEXT NOT NULL CHECK (row_status IN ('NORMAL', 'ARCHIVED')) DEFAULT 'NORMAL',
  username TEXT COLLATE BINARY NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'USER',
  email TEXT COLLATE BINARY DEFAULT NULL,
  nickname TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX idx_user_email ON user(email);

-- user_setting
CREATE TABLE user_setting (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  UNIQUE(user_id, key)
);

-- space
CREATE TABLE space (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}'
);

-- space membership
CREATE TABLE space_member (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'USER')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (space_id, user_id)
);

CREATE INDEX idx_space_member_user_id ON space_member(user_id, space_id);

-- memo
CREATE TABLE memo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  creator_id INTEGER NOT NULL,
  created_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  row_status TEXT NOT NULL CHECK (row_status IN ('NORMAL', 'ARCHIVED')) DEFAULT 'NORMAL',
  content TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL CHECK (visibility IN ('PUBLIC', 'PROTECTED', 'PRIVATE', 'SPACE')) DEFAULT 'PRIVATE',
  pinned INTEGER NOT NULL CHECK (pinned IN (0, 1)) DEFAULT 0,
  payload TEXT NOT NULL DEFAULT '{}',
  space_id INTEGER DEFAULT NULL
);

CREATE INDEX idx_memo_creator_id ON memo(creator_id);
CREATE INDEX idx_memo_space_id ON memo(space_id, row_status, created_ts DESC, id DESC);

-- memo_relation
CREATE TABLE memo_relation (
  memo_id INTEGER NOT NULL,
  related_memo_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  UNIQUE(memo_id, related_memo_id, type)
);

CREATE INDEX idx_memo_relation_related_type_memo
  ON memo_relation(related_memo_id, type, memo_id);

-- attachment
CREATE TABLE attachment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  creator_id INTEGER NOT NULL,
  created_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  filename TEXT NOT NULL DEFAULT '',
  blob BLOB DEFAULT NULL,
  type TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  memo_id INTEGER,
  storage_type TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX idx_attachment_creator_id ON attachment(creator_id);
CREATE INDEX idx_attachment_memo_id_type ON attachment(memo_id, type);

-- idp
CREATE TABLE idp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  identifier_filter TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}'
);

-- inbox
CREATE TABLE inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  sender_id INTEGER NOT NULL,
  receiver_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '{}'
);

-- memo reaction
CREATE TABLE reaction (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  creator_id INTEGER NOT NULL,
  memo_id INTEGER NOT NULL,
  reaction_type TEXT NOT NULL,
  UNIQUE(creator_id, memo_id, reaction_type)
);

-- memo_share
CREATE TABLE memo_share (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT    NOT NULL UNIQUE,
  memo_id    INTEGER NOT NULL,
  creator_id INTEGER NOT NULL,
  created_ts BIGINT  NOT NULL DEFAULT (strftime('%s', 'now')),
  expires_ts BIGINT  DEFAULT NULL,
  FOREIGN KEY (memo_id) REFERENCES memo(id) ON DELETE CASCADE
);

CREATE INDEX idx_memo_share_memo_id ON memo_share(memo_id);

-- user_identity
CREATE TABLE user_identity (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  provider   TEXT    NOT NULL,
  extern_uid TEXT    NOT NULL,
  created_ts BIGINT  NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_ts BIGINT  NOT NULL DEFAULT (strftime('%s', 'now')),
  UNIQUE (provider, extern_uid),
  UNIQUE (user_id, provider)
);

CREATE INDEX idx_user_identity_user_id ON user_identity(user_id);

-- memo_embedding
CREATE TABLE memo_embedding (
  memo_id         INTEGER NOT NULL PRIMARY KEY,
  model           TEXT    NOT NULL,
  content_hash    TEXT    NOT NULL,
  embedding       BLOB    NOT NULL,
  memo_updated_ts BIGINT  NOT NULL
);

CREATE TABLE schedule_event (
  uid VARCHAR(32) NOT NULL PRIMARY KEY,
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
  FOREIGN KEY (space_id) REFERENCES space(id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_space_state_time ON schedule_event(space_id, state, start_ts);

CREATE TABLE schedule_reminder (
  event_uid VARCHAR(32) NOT NULL,
  user_id INTEGER NOT NULL,
  space_id INTEGER NOT NULL,
  minutes INTEGER NOT NULL,
  PRIMARY KEY (event_uid, user_id),
  FOREIGN KEY (event_uid) REFERENCES schedule_event(uid) ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_reminder_member ON schedule_reminder(space_id, user_id);

CREATE TABLE schedule_notice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_uid VARCHAR(32) NOT NULL,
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
  FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
);

CREATE TABLE schedule_follow (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  artist VARCHAR(160) NOT NULL,
  PRIMARY KEY (space_id, user_id, artist),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE TABLE schedule_attendance (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  event_uid VARCHAR(32) NOT NULL,
  choice VARCHAR(16) NOT NULL,
  PRIMARY KEY (space_id, user_id, event_uid),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (event_uid) REFERENCES schedule_event(uid) ON DELETE CASCADE
);

CREATE TABLE schedule_meetup (
  uid VARCHAR(36) NOT NULL PRIMARY KEY,
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  place VARCHAR(120) NOT NULL,
  meeting_ts BIGINT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (space_id, uid),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE TABLE schedule_application (
  space_id INTEGER NOT NULL,
  meetup_uid VARCHAR(36) NOT NULL,
  user_id INTEGER NOT NULL,
  decision VARCHAR(12) NOT NULL,
  changed_ns BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (space_id, meetup_uid, user_id),
  FOREIGN KEY (space_id, meetup_uid) REFERENCES schedule_meetup(space_id, uid) ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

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

CREATE TABLE schedule_fan_following (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id, target_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (space_id, target_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_fan_following_target ON schedule_fan_following(space_id, target_id);

CREATE TABLE schedule_fan_card (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  artist VARCHAR(160) NOT NULL,
  introduction VARCHAR(120) NOT NULL,
  allow_follow INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (space_id, user_id, artist),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE TABLE schedule_profile_sharing (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  visibility VARCHAR(16) NOT NULL,
  PRIMARY KEY (space_id, user_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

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
  snapshot TEXT NOT NULL,
  PRIMARY KEY (space_id, source),
  FOREIGN KEY (space_id) REFERENCES space(id) ON DELETE CASCADE
);

CREATE INDEX idx_schedule_feed_due ON schedule_feed(enabled, next_ts);

CREATE TABLE schedule_catalog (
  source VARCHAR(32) NOT NULL PRIMARY KEY,
  revision INTEGER NOT NULL,
  lease_until BIGINT NOT NULL,
  checked_ts BIGINT NOT NULL,
  synced_ts BIGINT NOT NULL,
  next_ts BIGINT NOT NULL,
  status VARCHAR(24) NOT NULL,
  snapshot TEXT NOT NULL
);

CREATE TABLE schedule_archive_event (
  event_key VARCHAR(32) NOT NULL PRIMARY KEY,
  event_day VARCHAR(10) NOT NULL,
  start_ts BIGINT NOT NULL,
  observed_ts BIGINT NOT NULL,
  search_text TEXT NOT NULL,
  payload TEXT NOT NULL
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
CREATE INDEX idx_archive_credit_search ON schedule_archive_credit(SUBSTR(search_name,1,96));
