# Aggregate analytics foundation

This branch adds daily global event counters in D1. It does not create a visitor profile or a persistent server-side player identifier. Distinct completions are recorded locally in a new storage key; only aggregate completion events are sent. The existing crossword:v1, active, last and seen keys are untouched. Completed puzzles from before rollout are not counted retroactively. Events are best effort and can be missed or duplicated across browsers/storage resets; do not interpret as unique people. All dates are UTC storage buckets (not convertible to IST day totals); traffic analytics remain separate in Cloudflare. The footer provides a privacy notice and opt-out; DNT/GPC are honored. Review privacy requirements before release.

## Release checklist
1. Export production D1 to a private location and verify restore; preserve available historical aggregate traffic separately, never in public GitHub.
2. Apply 0002_analytics.sql only to a staging DB and run CI/regression tests, including existing saved progress.
3. Configure a Cloudflare rate limit for POST /api/analytics before enabling public collection. Origin validation does not authenticate bots; this is a low-volume best-effort endpoint.
4. Verify privacy notice, opt-out, no identifying event data, and failure isolation.
5. Apply the additive migration in production only after backup verification. Deploy and smoke-test. Roll back code if needed; keep the new table intact.
6. Run scripts/analytics-report.sql privately in D1 console. Existing scheduled reviewed generation remains unchanged. Use mode demand and repeat counts to decide which inventory needs replenishment; do not automatically publish unreviewed puzzles.
7. Later phases: authenticated aggregate dashboard, rate-limited automatic mode-specific replenishment, retention policy, and optional consent-based returning-player analytics. No exact device identity is available.
