import assert from "node:assert/strict";
import { filterResources, resourceCatalog } from "../lib/resources/catalog";
import { contentMatches, interpretSearch } from "../lib/resources/smart-search";

const philadelphia = interpretSearch("Philadelphia");
assert.equal(philadelphia.place?.state, "PA");
assert.equal(philadelphia.place?.city, "Philadelphia");
assert.equal(philadelphia.place?.county, "Philadelphia County");

assert.equal(interpretSearch("Philly").place?.city, "Philadelphia");
assert.equal(interpretSearch("philadelpha").place, null);
assert.equal(interpretSearch("Pgh").place?.city, "Pittsburgh");
assert.equal(interpretSearch("Hbg").place?.city, "Harrisburg");
assert.equal(interpretSearch("NYC").place?.state, "NY");
assert.equal(interpretSearch("PA").place?.state, "PA");
assert.equal(interpretSearch("Pennsylvania").place?.state, "PA");
assert.equal(interpretSearch("delaware county").place?.state, "PA");
assert.equal(interpretSearch("Delaware").place?.state, "DE");

const phillyResults = filterResources(resourceCatalog, { state: "all", category: "all", query: "Philadelphia" });
assert.ok(phillyResults.length > 10);
assert.ok(phillyResults.some((entry) => entry.title.includes("SEPIA")));
assert.ok(phillyResults.some((entry) => entry.state === null));
assert.ok(phillyResults.every((entry) => entry.state === "PA" || entry.state === null));
const sepia = phillyResults.findIndex((entry) => entry.title.includes("SEPIA"));
const genericPa = phillyResults.findIndex((entry) => entry.state === "PA" && !/philadelphia|philly|bucks|chester|montgomery|delaware county/i.test(`${entry.title} ${entry.description} ${entry.area} ${(entry.tags ?? []).join(" ")}`));
assert.ok(sepia >= 0 && genericPa >= 0 && sepia < genericPa);

const phillyTypo = filterResources(resourceCatalog, { state: "all", category: "all", query: "Philadelpha" });
assert.ok(phillyTypo.some((entry) => entry.state === "PA"));
assert.ok(phillyTypo.every((entry) => /philadelphia/i.test(`${entry.title} ${entry.description} ${entry.area}`)));

const scholarship = filterResources(resourceCatalog, { state: "all", category: "funding", query: "lancaster scholarship" });
assert.ok(scholarship.some((entry) => entry.title.includes("Lancaster")));

assert.equal(contentMatches("Zoning is local.", "Philadelphia", { national: true }), true);
assert.equal(contentMatches("New Jersey licensing office", "Philadelphia", { state: "NJ" }), false);
assert.equal(contentMatches("Pennsylvania recovery house license", "Philadelphia", { state: "PA" }), true);

const none = filterResources(resourceCatalog, { state: "all", category: "all", query: "zzzzqqqq" });
assert.equal(none.length, 0);

const nineEleven = interpretSearch("9/11");
assert.deepEqual(nineEleven.tokens, ["911"]);
assert.equal(nineEleven.place, null);
assert.ok(filterResources(resourceCatalog, { state: "all", category: "funding", query: "9/11" }).some((entry) => entry.slug === "september-11th-victim-compensation-fund"));
assert.ok(filterResources(resourceCatalog, { state: "all", category: "funding", query: "firefighter" }).some((entry) => entry.slug === "fealgood-foundation"));
assert.ok(filterResources(resourceCatalog, { state: "PA", category: "funding", query: "Pennsylvania" }).some((entry) => entry.slug === "pa-bridge-to-recovery-housing"));
assert.ok(filterResources(resourceCatalog, { state: "all", category: "funding", query: "rent help" }).some((entry) => entry.slug === "pa-bridge-to-recovery-housing"));
assert.ok(filterResources(resourceCatalog, { state: "all", category: "funding", query: "scholarship" }).some((entry) => entry.title === "PA Bridge to Recovery Housing"));

// Unknown cities must never silently turn into another location.
assert.equal(interpretSearch("Portland").place, null);
assert.equal(interpretSearch("Newark").place, null);
for (const [query, state] of [["Newark DE", "DE"], ["Newark NJ", "NJ"], ["Newark Delaware", "DE"]]) {
  const search = interpretSearch(query);
  assert.equal(search.place?.city, "Newark");
  assert.equal(search.place?.state, state);
  assert.deepEqual(search.contentTokens, []);
}
for (const query of ["Boston MA", "Boston, Massachusetts", "MA Boston"]) {
  assert.equal(interpretSearch(query).place?.city, "Boston");
  assert.deepEqual(interpretSearch(query).contentTokens, []);
  const results = filterResources(resourceCatalog, { state: "all", category: "all", query });
  const plain = filterResources(resourceCatalog, { state: "all", category: "all", query: "Boston" });
  assert.deepEqual(results.map((entry) => entry.id).sort(), plain.map((entry) => entry.id).sort());
}
assert.deepEqual(interpretSearch("food Boston MA").contentTokens, ["food"]);
assert.equal(interpretSearch("Boston NJ").place?.state, "NJ");
assert.deepEqual(interpretSearch("Boston NJ").contentTokens, ["boston"]);
