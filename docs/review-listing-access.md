# Client-review listing access

The GET-only `/api/integrations/review/listings`, `/listings/{slug}`, and `/filters`
endpoints reuse the existing public listing repository, published-status filters,
DTO allowlist, availability gates, and bounded pagination (maximum 25 per page).
They do not change database structure or write data.

Set `AFTERCARE_REVIEW_SEARCH_API_KEY` on the production Aftercare API only, using
a new secret distinct from `CAREY_SEARCH_API_KEY`. Set
`AFTERCARE_REVIEW_SEARCH_EXPIRES_AT` to a UTC ISO timestamp. Missing configuration,
a reused Carey key, or expired access fails closed before listing reads.
Removing the key revokes access; extending the timestamp permits another review.
Deploy configuration changes before testing, since deployments retain their own
environment snapshot.

Configure the isolated smart-search Preview with
`AFTERCARE_BASE_URL=https://www.aftercarecompass.com/api/integrations/review` and
`AFTERCARE_REVIEW_API_KEY` matching the review endpoint key. Keep the key on the
server, never in public variables, URLs, client bundles, Git, or the client link.
The review credential is not accepted by the Carey endpoint; the Carey credential
is not accepted by the review endpoint. Carey trial settings remain unchanged.

Review responses include `mapLocation` when the existing public-location policy can supply an approximate pin. Exact internal coordinates and record IDs are never returned. Virtual-only and ungeocoded listings have no pin. The Carey response schema is unchanged.
