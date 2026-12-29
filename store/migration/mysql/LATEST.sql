-- system_setting
CREATE TABLE `system_setting` (
  `name` VARCHAR(256) NOT NULL PRIMARY KEY,
  `value` LONGTEXT NOT NULL,
  `description` TEXT NOT NULL
);

-- user
CREATE TABLE `user` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `created_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `row_status` VARCHAR(256) NOT NULL DEFAULT 'NORMAL',
  `username` VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL UNIQUE,
  `role` VARCHAR(256) NOT NULL DEFAULT 'USER',
  `email` VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `nickname` VARCHAR(256) NOT NULL DEFAULT '',
  `password_hash` VARCHAR(256) NOT NULL,
  `avatar_url` LONGTEXT NOT NULL,
  `description` VARCHAR(256) NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX `idx_user_email` ON `user` (`email`);

-- user_setting
CREATE TABLE `user_setting` (
  `user_id` INT NOT NULL,
  `key` VARCHAR(256) NOT NULL,
  `value` LONGTEXT NOT NULL,
  UNIQUE(`user_id`,`key`)
);

-- space
CREATE TABLE `space` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `uid` VARCHAR(256) NOT NULL UNIQUE,
  `title` TEXT NOT NULL,
  `description` TEXT NOT NULL,
  `payload` JSON NOT NULL
);

-- space membership
CREATE TABLE `space_member` (
  `space_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `status` VARCHAR(256) NOT NULL,
  `role` VARCHAR(256) NOT NULL CHECK (`role` IN ('ADMIN', 'USER')),
  `sort_order` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`space_id`, `user_id`)
);

CREATE INDEX `idx_space_member_user_id` ON `space_member`(`user_id`, `space_id`);

-- memo
CREATE TABLE `memo` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `uid` VARCHAR(256) NOT NULL UNIQUE,
  `creator_id` INT NOT NULL,
  `created_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `row_status` VARCHAR(256) NOT NULL DEFAULT 'NORMAL',
  `content` TEXT NOT NULL,
  `visibility` VARCHAR(256) NOT NULL DEFAULT 'PRIVATE',
  `pinned` BOOLEAN NOT NULL DEFAULT FALSE,
  `payload` JSON NOT NULL,
  `space_id` INT DEFAULT NULL
);

CREATE INDEX `idx_memo_space_id` ON `memo`(`space_id`, `row_status`, `created_ts`, `id`);
CREATE INDEX `idx_memo_creator_id` ON `memo`(`creator_id`);

-- memo_relation
CREATE TABLE `memo_relation` (
  `memo_id` INT NOT NULL,
  `related_memo_id` INT NOT NULL,
  `type` VARCHAR(256) NOT NULL,
  UNIQUE(`memo_id`,`related_memo_id`,`type`)
);

CREATE INDEX `idx_memo_relation_related_type_memo`
  ON `memo_relation`(`related_memo_id`, `type`, `memo_id`);

-- attachment
CREATE TABLE `attachment` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `uid` VARCHAR(256) NOT NULL UNIQUE,
  `creator_id` INT NOT NULL,
  `created_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `filename` TEXT NOT NULL,
  `blob` MEDIUMBLOB,
  `type` VARCHAR(256) NOT NULL DEFAULT '',
  `size` INT NOT NULL DEFAULT '0',
  `memo_id` INT DEFAULT NULL,
  `storage_type` VARCHAR(256) NOT NULL DEFAULT '',
  `reference` TEXT NOT NULL DEFAULT (''),
  `payload` TEXT NOT NULL
);

CREATE INDEX `idx_attachment_creator_id` ON `attachment`(`creator_id`);
CREATE INDEX `idx_attachment_memo_id_type` ON `attachment`(`memo_id`, `type`);

-- idp
CREATE TABLE `idp` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `uid` VARCHAR(256) NOT NULL UNIQUE,
  `name` TEXT NOT NULL,
  `type` TEXT NOT NULL,
  `identifier_filter` VARCHAR(256) NOT NULL DEFAULT '',
  `config` TEXT NOT NULL
);

-- inbox
CREATE TABLE `inbox` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `created_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sender_id` INT NOT NULL,
  `receiver_id` INT NOT NULL,
  `status` TEXT NOT NULL,
  `message` TEXT NOT NULL
);

-- memo reaction
CREATE TABLE `reaction` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `created_ts` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `creator_id` INT NOT NULL,
  `memo_id` INT NOT NULL,
  `reaction_type` VARCHAR(256) NOT NULL,
  UNIQUE(`creator_id`,`memo_id`,`reaction_type`)
);

-- memo_share
CREATE TABLE `memo_share` (
  `id`         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `uid`        VARCHAR(255) NOT NULL UNIQUE,
  `memo_id`    INT          NOT NULL,
  `creator_id` INT          NOT NULL,
  `created_ts` BIGINT       NOT NULL DEFAULT (UNIX_TIMESTAMP()),
  `expires_ts` BIGINT       DEFAULT NULL,
  FOREIGN KEY (`memo_id`) REFERENCES `memo`(`id`) ON DELETE CASCADE
);

CREATE INDEX `idx_memo_share_memo_id` ON `memo_share`(`memo_id`);

-- user_identity
CREATE TABLE `user_identity` (
  `id`         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `user_id`    INT          NOT NULL,
  `provider`   VARCHAR(256) NOT NULL,
  `extern_uid` VARCHAR(256) NOT NULL,
  `created_ts` BIGINT       NOT NULL DEFAULT (UNIX_TIMESTAMP()),
  `updated_ts` BIGINT       NOT NULL DEFAULT (UNIX_TIMESTAMP()),
  UNIQUE (`provider`, `extern_uid`),
  UNIQUE (`user_id`, `provider`)
);

CREATE INDEX `idx_user_identity_user_id` ON `user_identity`(`user_id`);

-- memo_embedding
CREATE TABLE `memo_embedding` (
  `memo_id`         INT        NOT NULL PRIMARY KEY,
  `model`           TEXT       NOT NULL,
  `content_hash`    CHAR(64)   NOT NULL,
  `embedding`       MEDIUMBLOB NOT NULL,
  `memo_updated_ts` BIGINT     NOT NULL
);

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

CREATE TABLE schedule_follow (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  artist VARCHAR(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (space_id, user_id, artist),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE TABLE schedule_attendance (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  event_uid VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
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
  snapshot MEDIUMTEXT NOT NULL,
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
  snapshot MEDIUMTEXT NOT NULL
);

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
CREATE INDEX idx_archive_credit_search ON schedule_archive_credit(search_name(96));
