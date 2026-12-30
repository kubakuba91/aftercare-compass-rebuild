# Aftercare search tracking — implementation and activation

## Current status

The user explicitly authorized a separate PathOS tracking database on 2026-12-18.
Only the new Neon project `long-shape-13800125` / resource
`store_5gy6MRcdaDP3HSGy` was initialized. Its `pathos_search_app` role can access
only the new service table and cannot create tables. Aftercare and Carey production
code, databases and credentials remain unchanged.

The isolated service is deployed from the private repository
`kubakuba91/aftercare-pathos-search-engine`, main commit
`1cbd61550ed4d27446783931d36afe5a0d6e0f91`. Its stable API is
`https://aftercare-pathos-search-engine.vercel.app`. Actual PathOS journal,
concurrent persistence, restart restoration, rollback, idempotency, access separation
and retention tests passed against disposable records in this new database.
The tested records were removed afterward.

The dashboard's canonical route is `/aftercare`, with a personal reviewer codes.
`dashboard.withpathos.com` is attached to the review project; its DreamHost CNAME
must resolve to `2acbc759a3085ded.vercel-dns-016.com` before that hostname works.
The review deployment's `/aftercare` route is the fallback while DNS propagates.

## Scope and data

A browser tab groups activity into an anonymous journey with a random UUID.
Thirty minutes without observed activity starts a new journey on the next page
mount. Search attempts, displayed results/errors, refinements, profile clicks,
call clicks and contact-link clicks are collected. Initial directory browsing
counts as a search attempt. It does not track form completion or activity on the
separate live profile site. A click never implies a call connected, an inquiry
was delivered, acceptance or placement.

Only server-signed observations can supply criteria, counts and shown listings.
Selections are restricted to the live filter catalog. City values are recorded
only when a returned published listing confirms that city; zero-result searches
retain state and filters, not an unvalidated city string. Named-provider searches
are recorded as a boolean, not the requested name. No raw query, transcript,
contact details, IP, user/account identity, precise location or referrer is sent
to the tracking service. Hosting platforms may maintain their own access logs.
Interpreted criteria can still be sensitive and are restricted to the team.

Browser events are observations, not independently verified user intent. DNT and
Global Privacy Control suppress collection. Browsers with unavailable storage
are not tracked. The bounded sessionStorage delivery queue is retried on page
mount, online events and every 15 seconds while mounted. Delivery uses keepalive
and never blocks navigation. Events may be missing if a browser closes, tracking
is blocked, or expired observations cannot be retried. The dashboard states this
coverage limitation. This is a browser retry queue, not a durable server outbox.

## PathOS boundary

`pathos-search-engine/` is a separately deployed service with a pinned, unchanged
PathOS 1.1 source snapshot. UPSTREAM.json records the source hashes. An
Aftercare-specific host extension (`aftercare.search.v1`) validates typed search
observations. It uses actual PathOS Start and event-ingestion operations. Domain
payloads live in an analytics projection; PathOS records their SHA-256 digests,
action and result metadata in its append-only journal. These observations retain
agent_claim provenance. No capability recommendation or resolution is authorized.
The Moment remains active; inactivity classification is a dashboard metric and
never a PathOS resolution. This does not extend the native 1.1 event vocabulary
or claim that its synthetic prototype is generally ready for customer records.

Each journey's SQLite engine snapshot and typed reporting projection commit in
one transaction to the separate Postgres store. Row locking serializes writers,
idempotent event IDs prevent double counting, and the response waits for durable
commit. Temporary filesystem state is discarded after each request. Whole expired
journeys (snapshot plus dedup journal and projection) are removed after seven days
from creation on authorized requests and by a daily Vercel cleanup at 03:00 UTC.
Expired records are excluded from reports immediately; physical removal can lag
until the next daily cleanup. Backups follow the storage provider's policy.
This small review bridge rewrites snapshots; it is not a high-volume production
analytics architecture or tamper-proof storage.

## Dashboard

`/aftercare` (also available at `/review/search-insights`) requires an individual, high-entropy reviewer code.
A successful login creates an HttpOnly, SameSite=Strict, eight-hour signed cookie;
production cookies are Secure. Access is checked before querying the service.
The client review share link alone does not grant dashboard access. Both search
tracking and dashboard routes are restricted to review previews or local testing.

The funnel counts unique journeys reaching stages, with direct contact from
results supported. Attempts are distinct from journeys. Pagination and repeated
impressions do not increase attempt totals. A bounded empty page with a next
cursor does not establish a zero-result search. Active journeys are excluded
from inferred drop-off counts until 30 minutes of inactivity. The report uses
journeys active in the selected period (including their full retained history),
not a strict event-time cohort. It shows the latest 200 journeys with an explicit
sample warning when capped; demand shows the top 30 groups and timelines the
latest 100 journeys. Refresh reloads the report; there is no live subscription.

## Activation plan — separate store only

1. Obtain explicit permission for an isolated PathOS search store. Never reuse an
   Aftercare or Carey database, credential, table or schema.
2. Provision a separately named store and restricted service role. Review and run
   only `pathos-search-engine/schema.sql` there. No other database scripts apply.
3. Deploy `pathos-search-engine/` as its own Vercel review service with Node 26.
   Set PATHOS_DATABASE_URL, PATHOS_SEARCH_WRITE_KEY and PATHOS_SEARCH_READ_KEY as Secrets. Configure the separate CRON_SECRET too.
   Read and write credentials must be different random values of at least 32
   characters. Keep deployment protection enabled and configure a server-only
   automation bypass if required for cross-project requests.
4. Configure the smart-search review project with PATHOS_SEARCH_URL,
   PATHOS_SEARCH_WRITE_KEY, PATHOS_SEARCH_READ_KEY, PATHOS_SEARCH_SIGNING_KEY and
   PATHOS_INSIGHTS_REVIEWERS (a JSON object mapping reviewer IDs to unique random codes of at least 32 characters each). Remove the former shared code and redeploy. The signing key and reviewer codes must be
   different random secrets. If needed, PATHOS_SEARCH_PROTECTION_BYPASS is scoped
   to the isolated service. None of these variables is NEXT_PUBLIC.
5. Run the actual PathOS/durable-store tests in the newly authorized isolated
   environment. Verify retry, concurrent writers, restart, failure rollback,
   projection-to-ledger digests and retention together. Verify unauthenticated
   dashboard access reveals no data and read keys cannot ingest.
6. Commit all source, deploy a preview, exercise search → results → refinement →
   contact, confirm the dashboard after reload, then update the existing client
   alias. Keep synthetic QA activity distinguishable from client-review traffic.

## Checks performed before store approval

- Tracking schema, signature/tamper/expiry, filter allowlists and privacy tests.
- Ingestion origin, body/schema, shown-listing binding and upstream-failure tests.
- Report attempt deduplication, pagination, errors, direct contact, inactivity and
  dashboard session tests.
- App TypeScript, ESLint and production Next build.
- Separate engine code typecheck; actual SQLite and isolated Postgres tests passed
  after approval, including concurrent writers, retries, rollback and retention.
- Dashboard visual/layout and expandable timeline reviewed with explicitly labeled
  synthetic examples, rendered without a database.
