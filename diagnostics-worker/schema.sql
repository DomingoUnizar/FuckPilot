-- FuckPilot diagnostics: standalone D1 database `fuckpilot-diagnostics`.
-- Apply: npx wrangler d1 execute fuckpilot-diagnostics --remote --file schema.sql
-- The caps live in CHECK constraints so they hold under concurrency: the Worker writes the quota rows
-- and the report in one batch (one transaction), and a CHECK failure rolls the whole batch back.
-- Keep 100 and 3 in step with DAILY_CAP / IP_DAILY_CAP in src/handler.mjs (a unit test compares them).

CREATE TABLE IF NOT EXISTS reports (
  id          TEXT PRIMARY KEY,
  day         TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  dedupe_hash TEXT NOT NULL UNIQUE,
  body        TEXT NOT NULL CHECK (length(body) <= 80000)
);
CREATE INDEX IF NOT EXISTS reports_received_at ON reports (received_at);

CREATE TABLE IF NOT EXISTS daily_quota (
  day  TEXT PRIMARY KEY,
  used INTEGER NOT NULL CHECK (used BETWEEN 0 AND 100)
);

-- key = SHA-256(secret salt, day, client IP): not reversible without the Worker secret, and a new key every day.
CREATE TABLE IF NOT EXISTS ip_quota (
  key  TEXT PRIMARY KEY,
  day  TEXT NOT NULL,
  used INTEGER NOT NULL CHECK (used BETWEEN 0 AND 3)
);

-- Emergency stop: accepting = '0' makes the Worker refuse every report (see package.json: pause / resume).
CREATE TABLE IF NOT EXISTS control (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO control (key, value) VALUES ('accepting', '1');
