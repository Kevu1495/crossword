-- Additive only. Existing puzzle tables and browser saves are unchanged.
CREATE TABLE IF NOT EXISTS analytics_daily (
  day_utc TEXT NOT NULL,
  event TEXT NOT NULL CHECK(event IN ('page_view','puzzle_start','puzzle_request','puzzle_complete','unique_complete','reveal','restart','repeat_served')),
  size INTEGER NOT NULL CHECK(size IN (0,7,11,15)),
  difficulty TEXT NOT NULL CHECK(difficulty IN ('none','easy','medium','hard')),
  count INTEGER NOT NULL DEFAULT 0 CHECK(count >= 0),
  PRIMARY KEY(day_utc,event,size,difficulty),
  CHECK((event = 'page_view' AND size = 0 AND difficulty = 'none') OR
        (event <> 'page_view' AND size IN (7,11,15) AND difficulty IN ('easy','medium','hard')))
) WITHOUT ROWID;
