-- Add consent scope and provenance without changing existing records.
ALTER TABLE analytics_browsers ADD COLUMN saved_progress_allowed INTEGER NOT NULL DEFAULT 0 CHECK(saved_progress_allowed IN (0,1));
ALTER TABLE analytics_browser_completed ADD COLUMN source TEXT NOT NULL DEFAULT 'live' CHECK(source IN ('live','saved_progress'));
