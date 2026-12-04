-- Private D1 console queries. The older analytics_daily UTC table is not merged.
SELECT day_ist,event,size,difficulty,count FROM analytics_daily_ist
ORDER BY day_ist DESC,event,size,difficulty;

WITH modes(size,difficulty) AS (
 VALUES (7,'easy'),(7,'medium'),(7,'hard'),(11,'easy'),(11,'medium'),(11,'hard'),(15,'easy'),(15,'medium'),(15,'hard')
), stock AS (
 SELECT size,difficulty,COUNT(*) AS published FROM puzzles WHERE published=1 GROUP BY size,difficulty
), demand AS (
 SELECT size,difficulty,SUM(CASE WHEN event='unique_complete' THEN count ELSE 0 END) AS completed,
 SUM(CASE WHEN event='repeat_served' THEN count ELSE 0 END) AS repeats
 FROM analytics_daily_ist WHERE day_ist >= date('now','+330 minutes','-6 days') GROUP BY size,difficulty
)
SELECT m.size,m.difficulty,COALESCE(s.published,0) AS published,
 COALESCE(d.completed,0) AS recent_completions,COALESCE(d.repeats,0) AS recent_repeats,
 CASE WHEN COALESCE(s.published,0)<10 OR COALESCE(d.repeats,0)>=3 THEN 'review replenishment' ELSE 'monitor' END AS recommendation
FROM modes m LEFT JOIN stock s USING(size,difficulty) LEFT JOIN demand d USING(size,difficulty)
ORDER BY m.size,m.difficulty;
