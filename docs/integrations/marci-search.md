# Local Marci search with real Aftercare listings

Run `npm run dev -- --hostname 127.0.0.1 --port 3100` and use the main search bar at `http://localhost:3100/search`.

## Local configuration

Set these in ignored `.env.local` (never commit their values):

```dotenv
MARCI_SEARCH_ENABLED=true
MARCI_SEARCH_PROVIDER=openai
MARCI_SEARCH_MODEL=gpt-5.4-nano
OPENAI_API_KEY=
MARCI_LISTINGS_SOURCE=aftercare_api
AFTERCARE_BASE_URL=https://www.aftercarecompass.com/api/integrations/carey
AFTERCARE_CAREY_API_KEY=
```

Production and the isolated review preview use the OpenAI Responses API for both passes with response storage disabled. Set `OPENAI_API_KEY` as a sensitive variable in the matching environment and redeploy. The parser accepts the configured model ID with or without an `openai/` prefix. Missing credentials disable model parsing. When interpretation is unavailable, a state or a complete US postal city can still be searched. A city without a state stays unqualified.

For local development, omit `MARCI_SEARCH_PROVIDER` to retain the existing gateway route. For gateway authentication, use either `AI_GATEWAY_API_KEY` or a fresh `VERCEL_OIDC_TOKEN` from the existing AI-enabled Vercel project. The model must be available in the live AI Gateway catalog; there is no hardcoded model default. Local testing verified `openai/gpt-5.4-nano` for structured extraction. Never print credentials.

The currently configured development OIDC credential expires after about 12 hours. To refresh it without overwriting custom local settings, pull Development variables into ignored `.env.development.local` with the existing project explicitly selected:

```sh
vercel env pull .env.development.local --project carey-placement-pilot --environment development --scope kuba-6863s-projects
```

Restart the dev server after refreshing. This does not update production variables or deploy code. Without AI authentication/model configuration, basic local interpretation is visibly labeled. Model failure also discloses fallback mode.

## Finding the existing listing key

The same read-only connector credential is stored as:

- `CAREY_SEARCH_API_KEY` on `aftercare-compass-production`.
- `AFTERCARE_CAREY_API_KEY` on `carey-placement-pilot`.

Both are Vercel Secret variables. Their metadata can be read, but their values cannot be exported or revealed after creation. `vercel env pull --environment production` cannot recover them. The test kit and exported Postman environment deliberately omit the live key. Use the original password-manager entry or private setup record and put the value only in local `.env.local` as `AFTERCARE_CAREY_API_KEY`.

Do not rotate one side independently. If the original value is lost, coordinated replacement requires explicit authorization to change production: create a new private value, update both named live projects, redeploy their current production revisions, verify the read-only connector and Carey, then store the same value locally. This can briefly interrupt the existing connection while the two deployments catch up. This local implementation does not perform that replacement or deploy anything.

## Data flow and scope

The form POSTs prose to `/api/marci/search`. Hosted Marci returns validated criteria. The server redirects to canonical `/search` parameters. Chip edits submit directly to `/search`, reset cursor pagination, and do not re-run interpretation or recreate removed filters.

`MARCI_LISTINGS_SOURCE=aftercare_api` is honored in development and explicitly enabled Vercel review previews. It cannot activate the connected data path on Production. The connected page returns before database reads, including auth/favorites/profile options. It obtains live allowed values from `/filters`, then GETs `/listings` with structured public criteria and a server-only bearer header. No patient identifiers or raw search prose are sent to the listing API. No database credentials, migrations, seeds, or direct database queries are needed.

The existing connector covers Pennsylvania sober living, five listings per page. City/state, population, documented MAT acceptance, amenities, insurance, weekly budget ceilings, and reported availability map to supported parameters. Unsupported conditions fail explicitly rather than being discarded. Scope restrictions stay intact. Pagination uses the returned cursor unchanged with the same filters, one search request per rendered page; an empty page may still offer a next page. The API does not expose a total count or global personalized relevance order, so the UI reports only the current page count.

Responses are schema-checked and rechecked against location, population, medication, budget and availability constraints. Explanations use actual listing fields; unknown prices and policies cannot become confirmed matches. Contact links open the actual Aftercare profile. No local referrals, favorites, or provider messages are submitted. Availability always needs provider confirmation.

Errors such as missing/incorrect credentials, 429 (including Retry-After), and service failures render as connection states, never zero results or demo listings. Bearer credentials are restricted to the official Aftercare HTTPS API; redirects are not followed. No secret is included in browser props, URLs, or logs.

## Verification

```sh
node --import tsx tests/marci-search.test.ts
node --import tsx tests/marci-search-route.test.ts
node --import tsx tests/marci-aftercare-client.test.ts
npm run typecheck
```

Run targeted ESLint on changed components and modules. AI SDK 7 requires Node 22 or newer. Transport fixtures are explicitly synthetic and confined to tests. A successful hosted interpretation does not prove a live listing connection: real end-to-end verification also requires the existing connector key and real API responses.

## Client review preview

The isolated `aftercare-smart-search-review` Vercel project deploys the committed review branch to the Preview environment only. Set `MARCI_REVIEW_MODE=true`, `MARCI_LISTINGS_SOURCE=aftercare_api`, `MARCI_SEARCH_ENABLED=true`, the configured model, and `AFTERCARE_CAREY_API_KEY` as a server-only Preview Secret. Use Vercel-managed OIDC for AI Gateway; never copy a short-lived local token to the hosted preview. No database, Clerk, billing, email, or SMS credentials are provisioned.

Both Preview environment and explicit review mode are required for hosted API-backed search. A Production deployment cannot enable this data path via the flag. The review root opens `/search`; production root behavior is unchanged. Review requests block application API routes other than smart-search interpretation. Production analytics are omitted and the review is marked noindex. Vercel Authentication protects the deployment, and a time-limited share link lets the client review without a Vercel account.

Hosted AI authentication may arrive through Vercel request context rather than an environment variable. The interpreter allows the SDK to resolve platform OIDC when VERCEL=1, while retaining basic local mode when no model/authentication is configured off-platform.
