# Shared-key rotation and local search verification — December 18, 2026

The user authorized replacing the shared Aftercare/Carey production connector key and redeploying their current production revisions. A new random value was stored as Secret in both production projects and in ignored local `.env.local`. The value is intentionally absent from this report, source code, and logs. The local environment file is mode 0600.

## Production deployment verification

| App | Production variable | Serving deployment | Preserved source commit |
| --- | --- | --- | --- |
| Aftercare | CAREY_SEARCH_API_KEY | dpl_7SUM1SNyVDKcG6FDLPCRYP3pKrRR | 02c932299f577bb9124b4a6f382f6347fce54546 |
| Carey | AFTERCARE_CAREY_API_KEY | dpl_24KTwKjgz82EenrnFFbPtu1cidCm | 2675d9a64fe54c5dfaae88e6ed28b82874c339f5 |

Both deployments reached READY. The live domain aliases were checked and point to these deployments. Aftercare's commit matches GitHub main. Carey is not Git-linked in Vercel, so its existing deployed source archive was rebuilt; its source commit metadata remained unchanged. No local working-tree source was uploaded or released.

Carey's homepage returned HTTP 200. Its unauthenticated `/api/state` returned the expected HTTP 401 without creating a session. The complete Carey intake workflow was not exercised because it would create persistent search records. No migrations, seeds, direct database operations, referrals, contacts, or provider messages were performed.

The attempted inclusion of Carey's preview secret was rejected by automatic approval review as outside the authorized two-live-app scope. The action was narrowed to production only and succeeded. The preview secret remains unchanged and will not authenticate against the rotated production connector; preview access needs a separately authorized update if required.

## Local full-flow verification

The local server runs at `http://localhost:3100`. Marci uses its configured hosted model with a refreshed short-lived development OIDC credential. The real listing source is Aftercare's existing read-only HTTPS connector; local search does not connect to a database.

- Submitting `phialdelphia, pa male sober living, mat accpeted` in the main search bar produced Philadelphia, PA; Men; sober living; documented MAT acceptance; and `marciMode=marci`. The live API returned zero listings for these combined documented requirements. The filter was preserved, not relaxed.
- A separate fresh search, `Reading, PA male sober living`, produced `marciMode=marci` and two real results: Refined Recovery Living and Transitions in Recovery — Reading.
- Both cards explained the actual listing evidence: sober living residence; located in Reading, PA; serves men. Medication policies were explicitly shown as not provided, rather than inferred.
- Refined Recovery Living reported a structured weekly price of $185. Provider availability was not represented as confirmed.
- A statewide unfiltered page rendered five real public listings and an opaque cursor link to the next page.
- Filter chips remained plain labels with removal controls; their dropdowns were not restored.

Parser, search-route, and API-adapter regression tests passed, as did TypeScript checking. The provided read-only connector smoke-test result is recorded in the chat execution output. The browser was left on the successful Reading search.

## Credential handling

Production settings retain Secret type. The replacement credential is available to the local server from ignored `.env.local`; do not paste it into chat or copy it into committed files. The temporary rotation copy was deleted after verification. The OIDC token is short-lived and will need a development refresh after expiry; see `marci-search.md` for the refresh workflow.
