-- New table only: the earlier UTC aggregate table is retained unchanged.
CREATE TABLE IF NOT EXISTS analytics_daily_ist (
  day_ist TEXT NOT NULL,
  event TEXT NOT NULL CHECK(event IN ('page_view','puzzle_start','puzzle_request','puzzle_complete','unique_complete','reveal','restart','repeat_served','resume','switch_unfinished','reveal_letter','reveal_word','word_check','load_failed','solve_active_under_5m','solve_active_5_15m','solve_active_over_15m')),
  size INTEGER NOT NULL CHECK(size IN (0,7,11,15)),
  difficulty TEXT NOT NULL CHECK(difficulty IN ('none','easy','medium','hard')),
  count INTEGER NOT NULL DEFAULT 0 CHECK(count >= 0),
  PRIMARY KEY(day_ist,event,size,difficulty),
  CHECK((event='page_view' AND size=0 AND difficulty='none') OR
    (event<>'page_view' AND size IN (7,11,15) AND difficulty IN ('easy','medium','hard')))
) WITHOUT ROWID;
