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
  PRIMARY KEY (space_id, meetup_uid, user_id),
  FOREIGN KEY (space_id, meetup_uid) REFERENCES schedule_meetup(space_id, uid) ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE TABLE schedule_fan_card (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  artist VARCHAR(160) NOT NULL,
  introduction VARCHAR(120) NOT NULL,
  PRIMARY KEY (space_id, user_id, artist),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);
