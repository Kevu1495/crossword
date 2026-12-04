-- Run privately in the Cloudflare D1 console. No public analytics read API.
SELECT day_utc, event, size, difficulty, count
FROM analytics_daily ORDER BY day_utc DESC, event, size, difficulty;

-- Inventory and aggregate recent demand. Unique completions are per-browser
-- best effort, not a count of unique people or remaining puzzles per person.
WITH demand AS (
  SELECT size, difficulty,
    SUM(CASE WHEN event='unique_complete' THEN count ELSE 0 END) AS completions,
    SUM(CASE WHEN event='repeat_served' THEN count ELSE 0 END) AS repeats
  FROM analytics_daily
  WHERE day_utc >= date('now','-7 days') GROUP BY size,difficulty
)
SELECT p.size,p.difficulty,COUNT(*) AS published_puzzles,
       COALESCE(d.completions,0) AS recent_unique_completions,
       COALESCE(d.repeats,0) AS recent_repeat_events
FROM puzzles p LEFT JOIN demand d ON d.size=p.size AND d.difficulty=p.difficulty
WHERE p.published=1 GROUP BY p.size,p.difficulty
ORDER BY p.size,p.difficulty;
