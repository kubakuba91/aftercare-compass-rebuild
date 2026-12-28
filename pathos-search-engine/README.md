# Aftercare PathOS search tracking

Private, isolated search-event service. Uses the pinned PathOS Moment Engine,
a dedicated Postgres database and a restricted application role. No Aftercare or
Carey database connection is configured here.

Production is deployed from this repository's main branch. Vercel runs daily
cleanup at 03:00 UTC and requests also remove journeys older than seven days.
Expired records are hidden from reports immediately; scheduled physical cleanup
can lag until the next daily run. Backups follow the storage provider's policy.

Required server Secrets: PATHOS_DATABASE_URL, PATHOS_SEARCH_WRITE_KEY,
PATHOS_SEARCH_READ_KEY and CRON_SECRET. Read, write and cleanup credentials are
separate. No secrets belong in source or logs.

`npm test` checks the real local PathOS journal and pinned source hashes. The
isolated durable test is skipped unless both PATHOS_TEST_DATABASE_URL and the
explicit new-resource guard are set. It creates and removes only its own random
synthetic journey IDs.

The API ingests bounded aftercare.search.v1 observations, journals their digests
through actual PathOS Start/events operations and atomically persists its engine
snapshot and reporting projection. Contact clicks are observations, not completed
calls, submitted referrals, acceptance or placements. No raw query is retained.
