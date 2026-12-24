-- Separate Robot Watch database. No visitor-event storage.
CREATE TABLE IF NOT EXISTS robot_probes (minute INTEGER PRIMARY KEY, status INTEGER NOT NULL, ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS robot_days (day TEXT PRIMARY KEY, record TEXT NOT NULL, release_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS robot_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
