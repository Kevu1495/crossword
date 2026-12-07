# Aggregate crossword analytics

No new footer, pop-up, cookies, visitor identifiers, raw IP addresses, device fingerprints, individual puzzle IDs, typed answers or exact interaction timestamps are collected by the custom analytics application. Browser-only distinct completion history stays local. DNT/GPC and existing local opt-out values are honored. The HTTP platform itself still processes requests normally. Existing Cloudflare traffic reports are separate. Do not use either source to identify or follow a particular visitor.

Collection is OFF by default on both client and server. To activate later, set VITE_ANALYTICS_ENABLED=true when building and explicitly enable analytics_settings id=1 only after privacy.kevinp.dev publishes an appropriate notice, applicable consent requirements are assessed, and rate limiting is configured. The server only accepts validated fixed-field counters. A public write-only endpoint can be abused by forged clients; origin checks are not authentication. The private report is read via authenticated D1 credentials, never a public endpoint.

## Metrics
- Page views, starts, requests, completions, local-first distinct completions, repeats, resets.
- Resumed saved progress, switch away from unfinished puzzle (not necessarily permanent abandonment), check word, letter and word reveals, load failure.
- Coarse estimated active interaction time bands for completed play segments; capped gaps, hidden/blur pauses, no exact solving duration. Reloads/resumes do not recover prior elapsed time. No per-player server report.
- Published inventory by all nine modes, recent aggregate demand and repeat signals. Recent distinct completion events are not unique players, and do not imply depletion of inventory.
- New daily buckets use UTC midnight (migration 0006). Older daily records are preserved as whole time ranges displayed in UTC; the earlier 0002 UTC table remains separate. No retrospective completion backfill. Existing consent expiry boundaries are preserved in UTC; new profiles expire on a UTC day boundary.

## Release gates
1. Backup production D1 privately; verify recovery. Do not put exports or visitor data in the public repository.
2. Apply migrations in isolated staging and run automated checks. Existing browser keys and puzzle tables unchanged.
3. Publish external privacy policy and review applicable requirements, including opt-out mechanisms. If needed, enable a consent flow before collection.
4. Configure endpoint rate limiting and retention; default collection remains OFF. Disabled code may be deployed before activation; no collection until gates are met.
5. Apply additive migrations after a private export and recovery bookmark, verify restore separately before activation, and smoke-test. Keep tables on rollback. Deployment supports the existing manual dispatch and explicit [deploy-crossword-analytics] marker on a main push; ordinary pushes do not deploy.
6. Run scripts/analytics-report.sql in authenticated D1 or scripts/analytics_dashboard.py locally using a read-only API token and private output path.
7. Existing scheduled reviewed generator remains intact by default. After staging, migrations, policy and rate-limit verification, set GitHub repository variable CROSSWORD_DEMAND_REPLENISHMENT=true to enable bounded demand-driven generation (up to three modes, two candidates per mode per run). It checks all currently published and unpublished D1 puzzles for duplicate IDs/answers before generating. If the approved vocabulary is exhausted the job is a no-op; never relax editorial or grid quality. The existing publication step remains idempotent; no puzzle deletion.

## V2 consent-first release (proposed)
The consent banner is disabled by the build flag until release. The server gate stays off until explicitly enabled. The browser credential is generated only following affirmative consent, hashed in D1, expires after 90 days, and can be revoked without logging in. Decline and withdrawal never affect saved gameplay. The private dashboard is only deployed after the additive migration is staged and verified; all profile queries exclude expired records. Deploy the retention workflow, publish the privacy notice, verify unauthenticated access is denied and authenticated dashboard renders, exercise consent/reject/withdraw/GPC in Playwright, verify database restore, and only then enable the client and server gates. No IP or raw user agent is stored in application analytics. No historical individual progress is reconstructed.

### Saved progress sync
The revised single Accept analytics choice covers locally saved completed puzzle IDs and future activity. Previously consenting browsers must confirm the revised choice before importing history; their existing live records remain intact. Only completed IDs are uploaded, never letters. Imported completions are deduplicated and tagged as saved progress without fabricated dates or daily events. Withdrawal and expiry delete them with the browser profile. Historical progress is limited to retained local saves and the local completion ledger.

### Detailed dashboard
The private read-only dashboard presents global consented event totals, a UTC daily chart, puzzle-mode demand, stock gap, engagement and coarse active-time bands, current profile breakdowns, and separate archived Cloudflare HTTP counts. No new collection or retention is introduced. Browser filters apply only to the inventory section. Ratios compare event counts rather than tracking sessions or people.
