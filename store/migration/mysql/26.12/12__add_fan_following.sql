ALTER TABLE schedule_fan_card ADD COLUMN allow_follow INTEGER NOT NULL DEFAULT 0;

CREATE TABLE schedule_fan_following (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id, target_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (space_id, target_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_fan_following_target ON schedule_fan_following(space_id, target_id);
