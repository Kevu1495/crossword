import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

class ConsentMigrationTest(unittest.TestCase):
    def test_additive_and_withdrawal(self):
        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("CREATE TABLE puzzles(id TEXT PRIMARY KEY)")
        db.execute("INSERT INTO puzzles VALUES ('puzzle')")
        migration = (ROOT / "worker/migrations/0005_consent_analytics.sql").read_text()
        db.executescript(migration)
        db.executescript(migration)
        key = "a"*64
        db.execute("INSERT INTO analytics_browsers VALUES (?,?,?,?,?,?,?,?)", (key,"2026-12-04","2027-03-04","2026-12-04","IN","desktop","Windows","Chrome"))
        db.execute("INSERT INTO analytics_browser_completed VALUES (?,?)",(key,"puzzle"))
        db.execute("INSERT INTO analytics_browser_daily VALUES (?,?,?,?,?,?,?)",(key,"2026-12-04","IN","puzzle_complete",7,"easy",1))
        db.execute("DELETE FROM analytics_browsers WHERE browser_key=?",(key,))
        self.assertEqual(db.execute("SELECT count(*) FROM analytics_browser_completed").fetchone()[0],0)
        self.assertEqual(db.execute("SELECT count(*) FROM analytics_browser_daily").fetchone()[0],0)
        self.assertEqual(db.execute("SELECT count(*) FROM puzzles").fetchone()[0],1)
