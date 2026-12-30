import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { searchSummary, prepareSearchSubmission } from "../lib/search-summary";
import { removeSearchFilterHref } from "../lib/search-filter-chips";
import { createSearchPostHandler } from "../lib/marci/post-handler";
import { normalizeConnectedSearchQuery } from "../lib/marci/normalize-query";
import { emptySearch } from "../lib/marci/search";

async function main() {
  const criteria = { q: "Philadelphia, PA", type: "sober_living", population: "Men", amenity: "Pet Friendly", marci: "1", parsedQ: "Philadelphia, PA", parseVersion: "6" };
  const summary = searchSummary(criteria);
  assert.equal(summary, "Philadelphia, PA, sober living, Men, Pet Friendly");
  const removed = new URL(removeSearchFilterHref(criteria, "amenity", "Pet Friendly"), "https://example.com");
  assert.equal(searchSummary(Object.fromEntries(removed.searchParams)), "Philadelphia, PA, sober living, Men");
  assert.equal(searchSummary({ type: "continued_care" }), "");
  assert.equal(searchSummary({ q: "Gwynn Oak, MD", type: "continued_care", mat: "Methadone" }), "Gwynn Oak, MD, continued care, offering Methadone");
  const form = new URLSearchParams({ ...criteria, q: summary, searchSummary: summary, criteriaQuery: criteria.q });
  assert.equal(prepareSearchSubmission(new URLSearchParams(form)).unchanged, true);
  const request = (params: URLSearchParams) => new NextRequest("http://localhost:3100/api/marci/search", { method: "POST", headers: { origin: "http://localhost:3100", host: "localhost:3100" }, body: params });
  let calls = 0;
  const interpret = async () => { calls++; return { mode: "marci" as const, criteria: { ...emptySearch(), location: "Philadelphia, PA", type: "sober_living" as const, population: ["Men"] } }; };
  const POST = createSearchPostHandler(interpret);
  const unchanged = new URL((await POST(request(form))).headers.get("location")!).searchParams;
  assert.equal(calls, 0); assert.equal(unchanged.get("q"), criteria.q); assert.equal(unchanged.get("amenity"), "Pet Friendly");
  const edited = new URLSearchParams(form); edited.set("q", "Philadelphia, PA, men’s sober living");
  const result = new URL((await POST(request(edited))).headers.get("location")!).searchParams;
  assert.equal(calls, 1); assert.equal(result.has("amenity"), false); assert.equal(result.get("population"), "Men");
  assert.equal(result.has("searchSummary"), false); assert.equal(result.has("criteriaQuery"), false);
  const getHref = await normalizeConnectedSearchQuery(Object.fromEntries(form), interpret);
  const getParams = new URL(getHref!, "https://example.com").searchParams;
  assert.equal(calls, 1); assert.equal(getParams.get("q"), criteria.q); assert.equal(getParams.get("amenity"), "Pet Friendly");
  const getEdited = new URL((await normalizeConnectedSearchQuery(Object.fromEntries(edited), interpret))!, "https://example.com").searchParams;
  assert.equal(calls, 2); assert.equal(getEdited.has("amenity"), false);
  const failed = new URL((await createSearchPostHandler(async () => ({ mode: "unavailable" }))(request(edited))).headers.get("location")!).searchParams;
  assert.equal(failed.get("marciNotice"), "unavailable"); assert.equal(failed.get("q"), edited.get("q"));
  console.log("Unified search synchronization passed: chips, unchanged submissions, edited replacement, GET filters and failures.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
