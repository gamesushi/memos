CREATE TABLE schedule_profile_sharing (
  space_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  visibility VARCHAR(16) NOT NULL,
  PRIMARY KEY (space_id, user_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_member(space_id, user_id) ON DELETE CASCADE
);
