-- Additive: consented browser progress. No IP addresses or raw user agents.
CREATE TABLE IF NOT EXISTS analytics_browsers (
  browser_key TEXT PRIMARY KEY CHECK(length(browser_key)=64),
  consent_day TEXT NOT NULL,
  expires_day TEXT NOT NULL,
  last_day TEXT NOT NULL,
  country TEXT NOT NULL CHECK(length(country)=2),
  device TEXT NOT NULL CHECK(device IN ('desktop','mobile','tablet','unknown')),
  os TEXT NOT NULL,
  browser TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS analytics_browser_daily (
  browser_key TEXT NOT NULL REFERENCES analytics_browsers(browser_key) ON DELETE CASCADE,
  day_ist TEXT NOT NULL,
  country TEXT NOT NULL,
  event TEXT NOT NULL,
  size INTEGER NOT NULL,
  difficulty TEXT NOT NULL,
  count INTEGER NOT NULL CHECK(count>=0),
  PRIMARY KEY(browser_key,day_ist,country,event,size,difficulty)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS analytics_browser_completed (
  browser_key TEXT NOT NULL REFERENCES analytics_browsers(browser_key) ON DELETE CASCADE,
  puzzle_id TEXT NOT NULL REFERENCES puzzles(id),
  PRIMARY KEY(browser_key,puzzle_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS analytics_browsers_expiry ON analytics_browsers(expires_day);
CREATE INDEX IF NOT EXISTS analytics_browser_daily_date ON analytics_browser_daily(day_ist,country);
