import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { careyAccessStatus } from "../lib/carey/auth";
import { CareyInputError, parseCareySearch, careySearchWhere } from "../lib/carey/search";
import { careyListingSelect, toCareyListing, type CareyListingRecord } from "../lib/carey/listing";
import { createCareyHandlers, type CareyDependencies } from "../lib/carey/handlers";

const key = "test-only-connector-key-0123456789abcdef";
const request = (query = "", token = key) => new Request(`http://localhost/api/integrations/carey/listings${query}`, { headers: { Authorization: `Bearer ${token}` } });
const filters = { population: ["Men", "Women", "Gender-responsive (Men only)"], insurance: ["Medicaid"], mat: ["Methadone"], amenity: ["Parking"], levelOfCare: ["IOP"] };
const profile = (slug = "alpha"): CareyListingRecord => ({
  slug, programName: `House ${slug}`, type: "sober_living", publicCity: "Reading", publicState: "PA",
  description: "<p>Public program description</p>", websiteUrl: "https://example.com", admissionsContactPhone: "555-0100",
  populationServedOptions: ["Gender-responsive (Men only)"], specialtyPopulations: [], levelsOfCare: [],
  amenities: ["Parking"], insuranceAccepted: ["Medicaid"], matAccepted: ["Methadone"], pricePerWeek: 185,
  telehealthMode: null, statesServed: [], bedsAvailable: 2, bedsAvailableUpdatedAt: new Date("2026-12-01T00:00:00Z"),
  acceptingNewPatients: null, acceptingNewPatientsUpdatedAt: null, ownershipStatus: "claimed", verificationTier: 1,
  organization: { type: "aftercare_sober_living", subscriptionPlan: "professional", subscriptionStatus: "active", trialEndsAt: null }
});
const deps: CareyDependencies = { filters: async () => filters, find: async () => profile(), list: async () => [profile()] };

test("Carey authentication fails closed and requires a bearer token", () => {
  assert.equal(careyAccessStatus(null, key), 401);
  assert.equal(careyAccessStatus(`Bearer ${key}`, key), 200);
  assert.equal(careyAccessStatus(`Bearer ${key}extra`, key), 401);
  assert.equal(careyAccessStatus(`Basic ${key}`, key), 401);
  assert.equal(careyAccessStatus(`Bearer ${key}`, "short"), 503);
});

test("invalid and unauthorized calls cannot reach data dependencies", async () => {
  let calls = 0;
  const handlers = createCareyHandlers({ ...deps, list: async () => { calls++; return []; }, filters: async () => { calls++; return filters; } }, key);
  assert.equal((await handlers.search(request("", "wrong"))).status, 401);
  assert.equal((await handlers.search(request("?limit=0"))).status, 400);
  assert.equal((await handlers.search(request("?city=Reading"))).status, 400);
  assert.equal((await handlers.search(request("?state=ZZ"))).status, 400);
  assert.equal(calls, 0);
  const badFilter = await handlers.search(request("?insurance=Unknown"));
  assert.equal(badFilter.status, 400);
  assert.equal(calls, 1); // filter metadata only, no listing query
});

test("query validation rejects ambiguous, unbounded, and misspelled requests", () => {
  for (const query of ["limit=26", "available=yes", "limit=2&limit=3", "typo=1", "maxPricePerWeek=-1", "cursor=../secret", "q=" + "a".repeat(201)]) {
    assert.throws(() => parseCareySearch(new URLSearchParams(query)), CareyInputError);
  }
  assert.equal(parseCareySearch(new URLSearchParams("state=pennsylvania")).state, "PA");
});

test("search predicates always restrict publication and preserve legacy filter matching", () => {
  const input = parseCareySearch(new URLSearchParams("city=Reading&state=PA&population=Men&insurance=Medicaid&mat=Methadone&maxPricePerWeek=200"));
  const where = JSON.stringify(careySearchWhere(input, filters.population));
  assert.ok(where.includes('"status":"published"'));
  assert.ok(where.includes('"type":"sober_living"'));
  assert.ok(where.includes("Gender-responsive (Men only)"));
  assert.ok(where.includes("Reading"));
  assert.ok(where.includes('"lte":200'));
  assert.ok(where.includes('"hasSome":["Medicaid"]'));
  assert.ok(!where.includes("streetAddress"));
});

test("response allowlist omits internal fields, addresses, and gated bed counts", () => {
  const raw = { ...profile(), streetAddress: "private", orgId: "private", admissionsContactEmail: "private", stripeSubscriptionId: "private" };
  const dto = toCareyListing(raw);
  const serialized = JSON.stringify(dto);
  assert.ok(!serialized.includes("private"));
  assert.deepEqual(dto.population, ["Men"]);
  assert.equal(dto.availability.status, "reported_available");
  assert.equal(dto.availability.reportedAt, "2026-12-01T00:00:00.000Z");
  assert.equal(dto.description, "Public program description");
  const hidden = toCareyListing({ ...raw, ownershipStatus: "unclaimed" });
  assert.equal(hidden.availability.status, "contact_program");
  assert.equal(hidden.availability.bedsAvailable, null);
  assert.equal(hidden.availability.reportedAt, null);
  for (const field of ["streetAddress", "latitude", "longitude", "orgId", "referrals", "leads", "admissionsContactEmail"]) assert.ok(!(field in careyListingSelect));
  assert.equal(toCareyListing({ ...raw, websiteUrl: "javascript:alert(1)" }).contact.website, null);
});

test("pagination scans past hidden availability without skipping the next match", async () => {
  const rows = [profile("alpha"), { ...profile("beta"), ownershipStatus: "unclaimed" as const }, profile("gamma")];
  const handlers = createCareyHandlers({ ...deps, list: async (where, take) => {
    const clauses = where.AND as Array<{ slug?: { gt: string } }>;
    const after = clauses[1]?.slug?.gt ?? "";
    return rows.filter(row => row.slug > after).slice(0, take);
  } }, key);
  const first = await handlers.search(request("?available=true&limit=1"));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-store");
  const a = await first.json();
  assert.deepEqual(a.data.map((row: { slug: string }) => row.slug), ["alpha"]);
  assert.equal(a.pagination.nextCursor, "alpha");
  const b = await (await handlers.search(request("?available=true&limit=1&cursor=alpha"))).json();
  assert.deepEqual(b.data.map((row: { slug: string }) => row.slug), ["gamma"]);
  assert.equal(b.pagination.nextCursor, null);
});

test("bounded scanning offers a continuation cursor when all reported availability is hidden", async () => {
  let scanned = 0;
  const handlers = createCareyHandlers({ ...deps, list: async (_where, take) => Array.from({ length: take }, () => ({ ...profile(`house-${String(++scanned).padStart(4, "0")}`), ownershipStatus: "unclaimed" as const })) }, key);
  const body = await (await handlers.search(request("?available=true"))).json();
  assert.equal(scanned, 250);
  assert.deepEqual(body.data, []);
  assert.equal(body.pagination.nextCursor, "house-0250");
});

test("details and filter discovery have consistent authenticated responses", async () => {
  const handlers = createCareyHandlers({ ...deps, find: async () => null }, key);
  assert.equal((await handlers.detail(request(), "missing")).status, 404);
  assert.equal((await handlers.detail(request(), "../bad")).status, 400);
  const response = await handlers.filters(request("?type=sober_living"));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).filters.population, ["Men", "Women"]);
  const failing = createCareyHandlers({ ...deps, find: async () => { throw new Error("secret database detail"); } }, key);
  const error = await failing.detail(request(), "alpha");
  assert.equal(error.status, 503);
  assert.ok(!(await error.text()).includes("secret"));
});


test("continued care reports the patient flag with its own update timestamp", () => {
  const dto = toCareyListing({ ...profile(), type: "continued_care", acceptingNewPatients: true,
    acceptingNewPatientsUpdatedAt: new Date("2026-12-02T12:00:00Z"), bedsAvailable: 99 });
  assert.equal(dto.availability.status, "reported_available");
  assert.equal(dto.availability.bedsAvailable, null);
  assert.equal(dto.availability.acceptingNewPatients, true);
  assert.equal(dto.availability.reportedAt, "2026-12-02T12:00:00.000Z");
});

test("OpenAPI exposes the three intended tools and matches the listing response allowlist", () => {
  const spec = JSON.parse(readFileSync(new URL("../public/carey-openapi.json", import.meta.url), "utf8"));
  assert.equal(spec.paths["/listings"].get.operationId, "searchListings");
  assert.equal(spec.paths["/listings/{slug}"].get.operationId, "getListing");
  assert.equal(spec.paths["/filters"].get.operationId, "getListingFilters");
  assert.deepEqual(spec.security, [{ careyBearer: [] }]);
  assert.deepEqual(Object.keys(toCareyListing(profile())).sort(), Object.keys(spec.components.schemas.Listing.properties).sort());
  assert.deepEqual(Object.keys(toCareyListing(profile()).availability).sort(), Object.keys(spec.components.schemas.Listing.properties.availability.properties).sort());
});
