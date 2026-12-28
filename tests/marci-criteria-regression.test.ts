import assert from "node:assert/strict";
import { emptySearch, marciSearchParams } from "../lib/marci/search";
import { aftercareRequestParams, listingMatchesRequest, aftercareListingSchema, AftercareConnectionError, searchWithInsuranceGroups } from "../lib/marci/aftercare-client";
import { isInsuranceCoverage } from "../lib/marci/vocabulary";

const vocabulary = {
  insurance: ["Medicaid", "Medicare", "Commercial Insurance", "Private Pay / Self-Pay", "Scholarship", "Sliding Scale", "State / Grant funded", "Highmark Wholecare (PA Medicaid)", "Aetna (Commercial)"],
  amenity: ["Pet Friendly", "Parking", "High-Speed WiFi", "ADA / wheelchair accessible"],
  levelOfCare: ["Sober Living", "Intensive Outpatient — IOP (ASAM 2.1)", "Partial Hospitalization — PHP (ASAM 2.5)"]
};
const generic = { ...emptySearch(), location: "Philadelphia, PA", insuranceAny: true };
const filters = { ...vocabulary, population: ["Men", "Women"], mat: ["Methadone"] };
const params = aftercareRequestParams(Object.fromEntries(marciSearchParams(generic, new URLSearchParams())), filters);
assert.equal(params.get("city"), "Philadelphia");
assert.equal(params.has("q"), false);
assert.deepEqual(params.getAll("insurance"), vocabulary.insurance.filter(isInsuranceCoverage));
assert.ok(!params.getAll("insurance").includes("Private Pay / Self-Pay"));
assert.ok(!params.getAll("insurance").includes("Scholarship"));
assert.ok(!params.getAll("insurance").includes("State / Grant funded"));
for (const unknown of ["Call for insurance", "No insurance accepted", "Insurance not listed", "Contact for Medicaid details"]) assert.equal(isInsuranceCoverage(unknown), false);
assert.deepEqual(aftercareRequestParams({ insurance: "Medicaid" }, filters).getAll("insurance"), ["Medicaid", "Highmark Wholecare (PA Medicaid)"]);
assert.throws(() => aftercareRequestParams({ insurance: "Unlisted Insurance" }, filters), AftercareConnectionError);
const named = marciSearchParams({ ...emptySearch(), location: "Philadelphia, PA", insurance: ["Medicaid"] }, new URLSearchParams("insuranceAny=yes"));
assert.equal(named.has("insuranceAny"), false);
const any = marciSearchParams(generic, new URLSearchParams("insurance=Medicaid"));
assert.equal(any.has("insurance"), false);

// Explicitly synthetic matching fixture: unknown payment data must never become a match.
const listing = aftercareListingSchema.parse({ slug: "synthetic", name: "Synthetic", type: "sober_living", profileUrl: "https://www.aftercarecompass.com/profiles/synthetic", location: { city: "Philadelphia", state: "PA" }, description: "", population: [], specialtyPopulations: [], levelsOfCare: [], amenities: [], insuranceAccepted: [], matAccepted: [], pricePerWeek: null, currency: "USD", delivery: { virtualOnly: false, statesServed: [] }, availability: { status: "contact_program", bedsAvailable: null, acceptingNewPatients: null, reportedAt: null, requiresConfirmation: true }, verified: false, contact: { phone: null, website: null } });
assert.equal(listingMatchesRequest(listing, params), false);
assert.equal(listingMatchesRequest({ ...listing, insuranceAccepted: ["Private Pay / Self-Pay"] }, params), false);
assert.equal(listingMatchesRequest({ ...listing, insuranceAccepted: ["Medicaid"] }, params), true);
console.log("Insurance constraints passed: complete live option mapping and unknown payment data.");


async function groupedCoverageRegression() {
  const coverage = Array.from({ length: 31 }, (_, index) => `Insurance ${index}`);
  const records = Array.from({ length: 68 }, (_, index) => ({ ...listing, slug: `fixture-${String(index).padStart(3, "0")}`, insuranceAccepted: [coverage[index % coverage.length], coverage[(index + 10) % coverage.length]] }));
  const params = new URLSearchParams({ type: "sober_living", state: "PA", city: "Philadelphia", limit: "25" });
  coverage.forEach(value => params.append("insurance", value));
  let calls = 0;
  const client = { search: async (request: URLSearchParams) => {
    calls++;
    assert.ok(request.getAll("insurance").length <= 10);
    assert.equal(request.get("city"), "Philadelphia");
    const matches = records.filter(row => row.slug > (request.get("cursor") || "") && request.getAll("insurance").some(value => row.insuranceAccepted.includes(value)));
    const data = matches.slice(0, 25);
    return { version: "1" as const, retrievedAt: "2026-12-18T16:00:00.000Z", data, pagination: { limit: 25, nextCursor: matches.length > 25 ? data.at(-1)!.slug : null } };
  } };
  const seen: string[] = [];
  for (let page = 0; page < 10; page++) {
    const response = await searchWithInsuranceGroups(params, client);
    seen.push(...response.data.map(row => row.slug));
    assert.ok(response.data.length <= 25);
    if (!response.pagination.nextCursor) break;
    params.set("cursor", response.pagination.nextCursor);
  }
  assert.deepEqual(seen, records.map(row => row.slug));
  assert.equal(new Set(seen).size, seen.length);
  assert.ok(calls > 4);
  // An availability scan may stop before finding a match in one group. Do not
  // jump over its unscanned records using another group's later results.
  const boundedParams = new URLSearchParams(params);
  boundedParams.delete("cursor");
  const bounded = await searchWithInsuranceGroups(boundedParams, { search: async request => request.getAll("insurance").includes("Insurance 0")
    ? { version: "1" as const, retrievedAt: "2026-12-18T16:00:00.000Z", data: [], pagination: { limit: 25, nextCursor: "fixture-005" } }
    : { version: "1" as const, retrievedAt: "2026-12-18T16:00:00.000Z", data: request.getAll("insurance").some(value => records[40].insuranceAccepted.includes(value)) ? [records[40]] : [], pagination: { limit: 25, nextCursor: null } } });
  assert.equal(bounded.pagination.nextCursor, "fixture-005");
  assert.equal(bounded.data.length, 0);
  console.log("Grouped insurance pagination passed: API value limits, complete plan coverage, deduplication, stable cursors and bounded availability scans.");
}
groupedCoverageRegression().catch(error => { console.error(error); process.exitCode = 1; });
