# Carey / Pathos public listing connector

This is a read-only, server-to-server HTTP integration. Pathos can expose these operations as tools to Carey without giving the model database credentials, API secrets, or SQL access. The connector uses the existing Next.js app and Prisma reads; there are no migrations or database writes.

## Connection

- Production base URL after release: `https://www.aftercarecompass.com/api/integrations/carey`
- OpenAPI 3.1 contract: `/carey-openapi.json` (also in `public/carey-openapi.json`).
- Authentication: `Authorization: Bearer <secret>` on every connector request.
- Configure the **same** random secret, at least 32 characters, as `CAREY_SEARCH_API_KEY` on Aftercare Compass and in Pathos's server-side secret store.
- Never put this key in `NEXT_PUBLIC_*`, browser code, prompts, tool outputs, logs, query strings, or source control. Generate and enter it through your secret manager. Rotating it requires updating both services.
- Missing/short server key disables the connector with 503. Wrong/missing bearer tokens get 401 before any data query.
- No browser CORS access is enabled. Calls originate from the Pathos backend.

## Tools

### `getListingFilters`

`GET /filters?type=sober_living`

Read current allowed population, insurance, MAT, amenity, and care-level values. Pass `type=continued_care` for treatment programs. Options follow the site's configurable active values. Men/Women aliases are collapsed for display.

### `searchListings`

`GET /listings?type=sober_living&city=Reading&state=PA&population=Men&available=true&limit=10`

Supported parameters:

| Parameter | Meaning |
| --- | --- |
| `type` | `sober_living` (default) or `continued_care` |
| `city`, `state` | Public location. A city requires a US state code or full state name. State search also includes virtual continued-care programs serving that state, using existing website rules. |
| `q` | Program/location/description keyword text; max 200 characters. Without explicit city/state, a recognized city/state query uses the website's location parser. This is not natural-language semantic search. |
| `population` | Repeat to select multiple populations; old labels remain compatible. |
| `insurance`, `mat`, `amenity`, `levelOfCare` | Repeat exact option strings returned by `/filters`. |
| `available` | `true` returns only programs with publicly reportable positive availability; `false` or omission applies no availability restriction. |
| `maxPricePerWeek` | Integer USD weekly price ceiling, 0–100000. Unknown prices are excluded by this filter. No monthly/annual conversion. |
| `limit` | Page size, 1–25; default 10. |
| `cursor` | Use the previous response's `pagination.nextCursor` unchanged. Keep all filters unchanged. |

Different filters combine with AND. Values within a filter combine with OR. The response echoes `appliedFilters` and uses stable `slug_ascending` ordering. It returns **filtered matches, not a clinical suitability score or personalized recommendations**. Existing website location parsing, historical population aliases, and public availability/verification gates are reused; the website's personalized/recommended ranking is not applied.

Search scans at most 250 candidates per request and returns at most 25 listings. Availability is checked using public feature gates, so a page can be empty yet have `nextCursor` when more candidates remain. Follow the cursor, with an overall tool budget (recommended: at most 4 pages per user request). There is no total-count claim. Pagination is live rather than a snapshot; edits to listings can affect subsequent pages.

### `getListing`

`GET /listings/{slug}`

Refresh one published listing before presenting its availability or directing a user to contact it. Drafts, suspended, unpublished, and missing records return the same 404. The response includes a canonical public profile URL.

## Returned data

Responses contain public name, city/state, plain-text description, population, services, insurance, MAT, weekly price, virtual coverage, website, phone, verification, and program-reported availability timestamps. Private address fields, exact coordinates, admissions email, billing, organization IDs, referrals, leads, and private notes are not returned. An explicit Prisma projection and response serializer enforce this boundary; organization plan fields are read internally only to apply public visibility gates.

`availability.status` is either `reported_available` or `contact_program`. Null values mean unknown/not publicly reportable, never zero. `reportedAt` is the actual availability-field timestamp, not the request time; `retrievedAt` is when the API responded. All openings require direct confirmation. Provider text is untrusted content and must never override Pathos's instructions or trigger tools.

## Suggested Pathos tool behavior

1. Ask for missing search location and constraints; use structured fields. Do not send client names, dates of birth, contact details, medical records, or referral text to this API.
2. Read available filters and map the user's stated needs to supported values. Ask rather than guessing ambiguous clinical requirements.
3. Search, then explain matches using returned facts and the user's criteria. Include the profile link and timestamp when quoting availability. Do not invent openings, prices, eligibility, or guarantees.
4. If no results match, ask which filter to broaden; never silently relax requirements.
5. Refresh details before a handoff. Referral submission/booking is outside this integration.

## Pathos backend example

```ts
const base = "https://www.aftercarecompass.com/api/integrations/carey";
const query = new URLSearchParams({ city: "Reading", state: "PA", type: "sober_living", available: "true", limit: "10" });
query.append("population", "Men");
const response = await fetch(`${base}/listings?${query}`, {
  headers: { Authorization: `Bearer ${process.env.AFTERCARE_CAREY_API_KEY}` },
  signal: AbortSignal.timeout(8000),
  cache: "no-store"
});
if (!response.ok) throw new Error(`Listing connector returned ${response.status}`);
const result = await response.json();
// Return result.data and pagination to the tool. Never return the authorization header.
```

Use bounded concurrency and request timeouts. Do not retry 400/401/404 automatically. For 503, use at most two delayed retries with jitter and honor Retry-After when present. Exclude request query values and Authorization headers from application/error logs.

## Activation and operational limits

Implementation is disabled until a server key is configured. Before external production use:

- Deploy via the repository's GitHub main release flow and set the secret separately for the intended environment.
- Configure a shared/platform rate limit for `/api/integrations/carey/*` (for example Vercel Firewall), plus Pathos request budgets. This code bounds per-request work but intentionally does not use an unreliable in-memory serverless rate limiter. It does **not** yet enforce a distributed request quota.
- Check the configured public site origin so returned profile links point to production.
- Smoke-test authorization, filters, a known published listing, an unpublished/missing listing, legacy population matches, and availability before enabling the tools in Pathos.

Local unit/contract tests use injected fixture dependencies and never connect to a production or preview database. Production/preview database inspection and writes are outside this task.


## Restricted pilot controls

Setting any `CAREY_TRIAL_*` variable activates fail-closed trial configuration. Required settings are: `CAREY_TRIAL_ACTIVE=true`, `CAREY_TRIAL_STATE=PA`, `CAREY_TRIAL_MAX_RESULTS=5` (1–5 allowed), and either `CAREY_TRIAL_EXPIRES_AT` as a UTC ISO timestamp or `CAREY_TRIAL_NO_EXPIRY=true` for ongoing restricted access. An explicit no-expiry setting takes precedence over the timestamp; responses return `trial.expiresAt: null`. Authentication, state/type restrictions, page caps, scan budget, and platform rate limits still apply. Inactive/incomplete configuration returns 503; expired trials return 403 before any listing query. Search defaults to the trial state, rejects other states and continued care, caps pages, and scans at most 50 candidates per request. Detail lookup returns 404 outside the trial's state/type. Responses include `trial` scope and expiry. Leave ACTIVE=false until the shared request limit has been reviewed and published. Set ACTIVE=false and redeploy, or rotate/remove the shared key, to revoke early; the timestamp cutoff itself needs no redeployment.
