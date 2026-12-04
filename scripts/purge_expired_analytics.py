"""Purge expired optional analytics profiles; leave gameplay and aggregate counts intact."""
from analytics_dashboard import query

if __name__ == "__main__":
    # D1 foreign keys normally cascade; explicit child cleanup also handles older data.
    expired="SELECT browser_key FROM analytics_browsers WHERE expires_day <= date('now','+330 minutes')"
    for table in ("analytics_browser_daily","analytics_browser_completed"):
        query(f"DELETE FROM {table} WHERE browser_key IN ({expired})")
    query("DELETE FROM analytics_browsers WHERE expires_day <= date('now','+330 minutes')")
    print("Expired consented analytics records purged.")
