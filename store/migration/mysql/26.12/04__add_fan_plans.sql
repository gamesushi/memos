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
