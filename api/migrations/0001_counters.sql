CREATE TABLE pack_downloads (
  pack_id TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
CREATE TABLE contact_daily (
  day TEXT PRIMARY KEY,
  sent INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE app_downloads (
  kind TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
