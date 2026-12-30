import assert from "node:assert/strict";
import { normalizeConnectedSearchQuery } from "../lib/marci/normalize-query";
import { emptySearch } from "../lib/marci/search";
async function main() {
  let calls = 0;
  const interpret = async () => { calls++; return { criteria: { ...emptySearch(), location: "Philadelphia, PA", population: ["Men"] }, mode: "marci" as const }; };
  const href = await normalizeConnectedSearchQuery({ q: "Unseen natural language", filters: "1", cursor: "old" }, interpret);
  const params = new URL(href!, "https://example.com").searchParams;
  assert.equal(params.get("q"), "Philadelphia, PA"); assert.equal(params.get("population"), "Men");
  assert.equal(params.get("filters"), "1"); assert.equal(params.has("cursor"), false);
  assert.equal(await normalizeConnectedSearchQuery(Object.fromEntries(params), interpret), null); assert.equal(calls, 1);
  const named = { q: "Example Health Center", parsedQ: "Example Health Center", parseVersion: "6" };
  assert.equal(await normalizeConnectedSearchQuery(named, interpret), null);
  await normalizeConnectedSearchQuery({ ...named, parseVersion: "2" }, interpret); assert.equal(calls, 2);
  const failure = await normalizeConnectedSearchQuery({ q: "Keep all of my original wording" }, async () => ({ mode: "unavailable" as const }));
  const failed = new URL(failure!, "https://example.com").searchParams;
  assert.equal(failed.get("q"), "Keep all of my original wording"); assert.equal(failed.get("marciNotice"), "unavailable");
  assert.equal(await normalizeConnectedSearchQuery(Object.fromEntries(failed), interpret), null);
  console.log("GET normalization passed: model delegation, parser versions, preserved filters, and explicit unavailable state without parsing loops.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
