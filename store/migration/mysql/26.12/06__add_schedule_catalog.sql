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

UPDATE schedule_feed SET next_ts=0 WHERE enabled=1 AND source<>'calendar';
