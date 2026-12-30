import assert from "node:assert/strict";
import {
  aftercareRequestParams, createAftercareClient, loadConnectedAftercareSearch,
  listingMatchesRequest, aftercareListingSchema, isConnectedAftercareSearchEnabled,
  connectionErrorMessage, AftercareConnectionError
} from "../lib/marci/aftercare-client";
import { removeSearchFilterHref } from "../lib/search-filter-chips";

// Explicitly synthetic transport fixtures; these never enter application data.
const filters = { population: ["Men", "Women"], insurance: ["Medicaid"], mat: ["Methadone", "Buprenorphine / Suboxone", "None"], amenity: ["Transportation"], levelOfCare: [] };
const listing = aftercareListingSchema.parse({
  slug: "synthetic-transport-test", name: "Synthetic transport fixture", type: "sober_living",
  profileUrl: "https://www.aftercarecompass.com/profiles/synthetic-transport-test",
  location: { city: "Philadelphia", state: "PA" }, description: "Test fixture", population: ["Men"],
  specialtyPopulations: [], levelsOfCare: [], amenities: ["Transportation"], insuranceAccepted: ["Medicaid"],
  matAccepted: ["Methadone"], pricePerWeek: 180, currency: "USD", delivery: { virtualOnly: false, statesServed: [] },
  availability: { status: "contact_program", bedsAvailable: null, acceptingNewPatients: null, reportedAt: null, requiresConfirmation: true },
  verified: false, contact: { phone: null, website: null }
});
const payload = { version: "1", retrievedAt: "2026-12-17T22:00:00.000Z", data: [listing], pagination: { nextCursor: "next-slug_12", limit: 5 } };
const query = { q: "Philadelphia, PA", type: "sober_living", population: "Men", matAny: "yes", maxPrice: "200" };
const env = { AFTERCARE_CAREY_API_KEY: "test-credential-".repeat(3) };

async function main() {
  const params = aftercareRequestParams(query, filters);
  for (const type of ["sober_living", "continued_care"]) {
    const city = aftercareRequestParams({ type, q: "Philadelphia", searchLocation: "Philadelphia", population: "Men", matAny: "yes" }, filters);
    assert.equal(city.get("city"), "Philadelphia");
    assert.equal(city.has("state"), false);
    assert.equal(city.has("q"), false);
    for (const state of ["PA", "MS"]) assert.equal(listingMatchesRequest({ ...listing, type, location: { city: "Philadelphia", state } }, city), true);
    assert.equal(listingMatchesRequest({ ...listing, type, location: { city: "Reading", state: "PA" } }, city), false);
    assert.equal(listingMatchesRequest({ ...listing, type, population: ["Women"] }, city), false);
    assert.equal(listingMatchesRequest({ ...listing, type, matAccepted: [] }, city), false);
  }
  const named = aftercareRequestParams({ q: "Philadelphia, PA Example Center", searchLocation: "Philadelphia, PA", searchKeywords: "Example Center" }, filters);
  assert.equal(named.get("city"), "Philadelphia");
  assert.equal(named.get("q"), "Example Center");
  assert.throws(() => aftercareRequestParams({ marciNotice: "unavailable" }, filters), error => error instanceof AftercareConnectionError && error.code === "interpretation_unavailable");
  assert.equal(params.get("city"), "Philadelphia");
  assert.equal(params.get("state"), "PA");
  assert.equal(params.get("maxPricePerWeek"), "200");
  assert.equal(params.get("limit"), "25");
  assert.deepEqual(params.getAll("mat"), ["Methadone", "Buprenorphine / Suboxone"]);
  assert.equal(params.has("q"), false);
  assert.equal(listingMatchesRequest(listing, params), true);
  for (const invalid of [
    { ...query, radius: "25" },
    { ...query, maxPrice: "unknown" }, { ...query, mat: "unlisted medication" }, { ...query, marciNotice: "clarify" }
  ]) assert.throws(() => aftercareRequestParams(invalid, filters), AftercareConnectionError);
  const nationwide = aftercareRequestParams({}, filters);
  assert.equal(nationwide.has("state"), false);
  assert.equal(nationwide.has("city"), false);
  assert.equal(listingMatchesRequest({ ...listing, location: { city: "Newark", state: "NJ" } }, nationwide), true);
  const ny = aftercareRequestParams({ q: "Albany, NY", type: "continued_care" }, filters);
  assert.equal(ny.get("state"), "NY");
  assert.equal(ny.get("city"), "Albany");
  assert.equal(ny.get("type"), "continued_care");
  assert.equal(listingMatchesRequest({ ...listing, type: "continued_care", location: { city: "Albany", state: "NY" } }, ny), true);
  assert.equal(listingMatchesRequest({ ...listing, location: { city: "Albany", state: "NY" } }, ny), false);
  assert.equal(listingMatchesRequest({ ...listing, type: "continued_care" }, ny), false);
  assert.equal(listingMatchesRequest({ ...listing, matAccepted: [] }, params), false);
  assert.equal(listingMatchesRequest({ ...listing, pricePerWeek: null }, params), false);
  assert.equal(listingMatchesRequest({ ...listing, population: ["Women"] }, params), false);
  assert.equal(listingMatchesRequest({ ...listing, location: { city: "Reading", state: "PA" } }, params), false);
  assert.equal(aftercareRequestParams({ ...query, mat: "Methadone" }, filters).getAll("mat").length, 1);
  assert.equal(aftercareRequestParams({ ...query, cursor: "next-slug_12" }, filters).get("cursor"), "next-slug_12");
  assert.equal(new URL(removeSearchFilterHref({ ...query, cursor: "old" }, "population"), "http://localhost").searchParams.has("cursor"), false);
  assert.equal(isConnectedAftercareSearchEnabled({ NODE_ENV: "production", MARCI_LISTINGS_SOURCE: "aftercare_api" }), false);
  assert.equal(isConnectedAftercareSearchEnabled({ NODE_ENV: "development", MARCI_LISTINGS_SOURCE: "aftercare_api" }), true);
  assert.equal(isConnectedAftercareSearchEnabled({ NODE_ENV: "production", VERCEL_ENV: "preview", MARCI_REVIEW_MODE: "true", MARCI_LISTINGS_SOURCE: "aftercare_api" }), true);
  assert.equal(isConnectedAftercareSearchEnabled({ NODE_ENV: "production", VERCEL_ENV: "preview", MARCI_REVIEW_MODE: "false", MARCI_LISTINGS_SOURCE: "aftercare_api" }), false);
  assert.equal(isConnectedAftercareSearchEnabled({ NODE_ENV: "production", VERCEL_ENV: "production", MARCI_REVIEW_MODE: "true", MARCI_LISTINGS_SOURCE: "aftercare_api" }), false);
  const calls: URL[] = [];
  const client = createAftercareClient({ env, fetchImpl: async (input, init) => {
    const url = new URL(String(input)); calls.push(url);
    assert.equal(init?.method, "GET"); assert.equal(init?.redirect, "error"); assert.equal(init?.cache, "no-store");
    assert.equal(url.toString().includes(env.AFTERCARE_CAREY_API_KEY), false);
    assert.equal((init?.headers as Record<string, string>).Authorization, `Bearer ${env.AFTERCARE_CAREY_API_KEY}`);
    return Response.json(url.pathname.endsWith("/filters") ? { version: "1", filters } : payload);
  } });
  const result = await loadConnectedAftercareSearch(query, client);
  assert.equal(result.error, undefined); assert.equal(result.response?.data[0].name, listing.name);
  await client.filters("continued_care");
  assert.equal(calls[2].searchParams.get("type"), "continued_care");
  assert.equal(calls.length, 3); assert.equal(calls[0].pathname.endsWith("/filters"), true);
  assert.equal(calls[1].searchParams.get("city"), "Philadelphia");
  for (const [status, code] of [[401, "unauthorized"], [429, "rate_limited"], [503, "unavailable"]] as const) {
    const failed = await loadConnectedAftercareSearch(query, createAftercareClient({ env, fetchImpl: async () => new Response(null, { status, headers: { "Retry-After": "45" } }) }));
    assert.equal(failed.error?.code, code); assert.equal(failed.response, undefined);
    if (status === 429) { assert.equal(failed.error?.retryAfter, 45); assert.match(connectionErrorMessage(failed.error!), /45 seconds/); }
  }
  const mismatch = await loadConnectedAftercareSearch(query, createAftercareClient({ env, fetchImpl: async input => Response.json(String(input).includes("/filters") ? { version: "1", filters } : { ...payload, data: [{ ...listing, population: ["Women"] }] }) }));
  assert.equal(mismatch.error?.code, "invalid_response"); assert.equal(mismatch.response, undefined);
  const restricted = await loadConnectedAftercareSearch({}, createAftercareClient({ env, fetchImpl: async input => Response.json(String(input).includes("/filters") ? { version: "1", filters } : { ...payload, trial: { state: "PA", limit: 5 } }) }));
  assert.equal(restricted.error?.code, "scope");
  assert.equal(restricted.response, undefined);
  const missing = await loadConnectedAftercareSearch(query, createAftercareClient({ env: {}, fetchImpl: async () => { throw Error("Must not fetch without a key"); } }));
  assert.equal(missing.error?.code, "not_configured");
  const emptyWithCursor = await loadConnectedAftercareSearch(query, createAftercareClient({ env, fetchImpl: async input => Response.json(String(input).includes("/filters") ? { version: "1", filters } : { ...payload, data: [] }) }));
  assert.equal(emptyWithCursor.response?.pagination.nextCursor, "next-slug_12");
  const reviewEnv = { AFTERCARE_BASE_URL: "https://www.aftercarecompass.com/api/integrations/review", AFTERCARE_REVIEW_API_KEY: "review-credential-".repeat(3), AFTERCARE_CAREY_API_KEY: "must-not-use-carey-key" };
  const review = await loadConnectedAftercareSearch(query, createAftercareClient({ env: reviewEnv, fetchImpl: async (input, init) => {
    assert.ok(new URL(String(input)).pathname.startsWith("/api/integrations/review/"));
    assert.equal((init?.headers as Record<string, string>).Authorization, `Bearer ${reviewEnv.AFTERCARE_REVIEW_API_KEY}`);
    return Response.json(String(input).includes("/filters") ? { version: "1", filters } : payload);
  } }));
  assert.equal(review.error, undefined);
  const noReviewKey = await loadConnectedAftercareSearch(query, createAftercareClient({ env: { ...reviewEnv, AFTERCARE_REVIEW_API_KEY: "" }, fetchImpl: async () => { throw Error("Must not fall back to shared Carey credentials"); } }));
  assert.equal(noReviewKey.error?.code, "not_configured");
  const unsafe = await loadConnectedAftercareSearch(query, createAftercareClient({ env: { ...env, AFTERCARE_BASE_URL: "https://unrelated.example/api/integrations/carey" }, fetchImpl: async () => { throw Error("Must not send the key to another host"); } }));
  assert.equal(unsafe.error?.code, "not_configured");
  console.log("Aftercare API adapter passed: live vocabulary, exact constraints, GET-only transport, key isolation, scope, cursor resets, empty pagination, and distinct error states.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
