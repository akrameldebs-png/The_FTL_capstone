PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS bot_sessions (
  chat_id TEXT PRIMARY KEY,
  step TEXT NOT NULL,
  data_json TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS harvest_reports (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  season_year INTEGER NOT NULL CHECK (season_year BETWEEN 2000 AND 2100),
  crop TEXT NOT NULL CHECK (crop IN ('wheat', 'barley')),
  governorate TEXT NOT NULL,
  city TEXT NOT NULL,
  planted_area_ha REAL NOT NULL CHECK (planted_area_ha > 0 AND planted_area_ha <= 100000),
  expected_harvest_percent INTEGER NOT NULL CHECK (expected_harvest_percent BETWEEN 0 AND 100),
  barriers_json TEXT NOT NULL,
  other_barrier TEXT,
  farmer_name TEXT,
  actual_harvested_area_ha REAL CHECK (
    actual_harvested_area_ha IS NULL OR
    (actual_harvested_area_ha >= 0 AND actual_harvested_area_ha <= planted_area_ha)
  ),
  consent_at TEXT NOT NULL,
  source_update_id INTEGER NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_harvest_reports_chat_created
  ON harvest_reports (chat_id, created_at DESC);

CREATE TABLE IF NOT EXISTS processed_updates (
  update_id INTEGER PRIMARY KEY,
  processed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_processed_updates_processed_at
  ON processed_updates (processed_at);
