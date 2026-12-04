-- Add UTC buckets without rewriting legacy daily data or browser consent.
CREATE TABLE IF NOT EXISTS analytics_daily_utc (
  day_utc TEXT NOT NULL,
  event TEXT NOT NULL CHECK(event IN ('page_view','puzzle_start','puzzle_request','puzzle_complete','unique_complete','reveal','restart','repeat_served','resume','switch_unfinished','reveal_letter','reveal_word','word_check','load_failed','solve_active_under_5m','solve_active_5_15m','solve_active_over_15m')),
  size INTEGER NOT NULL CHECK(size IN (0,7,11,15)),
  difficulty TEXT NOT NULL CHECK(difficulty IN ('none','easy','medium','hard')),
  count INTEGER NOT NULL DEFAULT 0 CHECK(count >= 0),
  PRIMARY KEY(day_utc,event,size,difficulty),
  CHECK((event='page_view' AND size=0 AND difficulty='none') OR
    (event<>'page_view' AND size IN (7,11,15) AND difficulty IN ('easy','medium','hard')))
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS analytics_browser_daily_utc (
 browser_key TEXT NOT NULL REFERENCES analytics_browsers(browser_key) ON DELETE CASCADE,
 day_utc TEXT NOT NULL,
 country TEXT NOT NULL,
 event TEXT NOT NULL,
 size INTEGER NOT NULL,
 difficulty TEXT NOT NULL,
 count INTEGER NOT NULL CHECK(count>=0),
 PRIMARY KEY(browser_key,day_utc,country,event,size,difficulty)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS analytics_browser_daily_utc_date ON analytics_browser_daily_utc(day_utc,country);
ALTER TABLE analytics_browsers ADD COLUMN consent_day_utc TEXT;
ALTER TABLE analytics_browsers ADD COLUMN last_day_utc TEXT;
ALTER TABLE analytics_browsers ADD COLUMN expires_at_utc TEXT;
CREATE VIEW IF NOT EXISTS analytics_profile_dates AS
 SELECT b.*,
 COALESCE(expires_at_utc,datetime(expires_day,'-330 minutes')) AS expiry_utc,
 COALESCE(consent_day_utc,datetime(consent_day,'-330 minutes') || ' to ' || datetime(consent_day,'+1110 minutes')) AS consent_utc,
 COALESCE(last_day_utc,datetime(last_day,'-330 minutes') || ' to ' || datetime(last_day,'+1110 minutes')) AS activity_utc
 FROM analytics_browsers b;
CREATE VIEW IF NOT EXISTS analytics_daily_report AS
 SELECT day_utc AS bucket_utc, day_utc AS period_day, 'UTC day' AS basis,event,size,difficulty,count FROM analytics_daily_utc
 UNION ALL
 SELECT datetime(day_ist,'-330 minutes') || ' to ' || datetime(day_ist,'+1110 minutes'), day_ist,'Legacy range',event,size,difficulty,count FROM analytics_daily_ist;
CREATE VIEW IF NOT EXISTS analytics_browser_daily_report AS
 SELECT browser_key,day_utc AS period_day,country,event,size,difficulty,count FROM analytics_browser_daily_utc
 UNION ALL
 SELECT browser_key,day_ist,country,event,size,difficulty,count FROM analytics_browser_daily;
