import assert from "node:assert/strict";
import { confirmedSearchStateHref } from "../lib/confirm-search-state";
import { createSearchInterpreter, preserveReviewedConstraints } from "../lib/marci/interpret";
import { interpretationParams } from "../lib/marci/interpretation-params";
import { emptySearch, MARCI_PARSER_VERSION } from "../lib/marci/search";
import { normalizeConnectedSearchQuery } from "../lib/marci/normalize-query";
import { removeSearchFilterHref } from "../lib/search-filter-chips";

async function main() {
  const filters = { population: ["Women"], mat: ["Methadone"], insurance: ["Medicare"], amenity: [], levelOfCare: [] };
  const criteria = { ...emptySearch(), location: "Philadelphia", population: ["Women"], mat: ["Methadone"], insurance: ["Medicare"] };
  const interpret = createSearchInterpreter({ configured: () => true, catalog: async () => ({ sober_living: filters, continued_care: filters }), generate: async () => criteria });
  const result = await interpret("Philadelphia women accepting methadone and Medicare");
  assert.equal(result.mode, "marci");
  assert.equal(result.stateRequired, true); assert.equal(result.criteria.needsClarification, false);
  const bareCity = createSearchInterpreter({ configured: () => true, catalog: async () => ({ sober_living: filters, continued_care: filters }), generate: async () => ({ ...emptySearch(), location: "Philadelphia", needsClarification: true, unappliedRequirements: ["State missing"] }) });
  const city = await bareCity("Philadelphia");
  assert.equal(city.mode, "marci"); assert.equal(city.criteria.needsClarification, false); assert.equal(city.stateRequired, true);
  const params = interpretationParams(result, "Philadelphia", new URLSearchParams("type=sober_living&cursor=old"));
  assert.equal(params.get("marciNotice"), "state"); assert.equal(params.get("confirmCity"), "Philadelphia");
  const cleared = new URL(removeSearchFilterHref(Object.fromEntries(params), "q"), "https://example.com").searchParams;
  assert.equal(cleared.has("confirmCity"), false); assert.equal(cleared.has("marciNotice"), false); assert.equal(cleared.get("mat"), "Methadone");
  assert.equal(await normalizeConnectedSearchQuery(Object.fromEntries(params), async () => { throw new Error("Must not parse-loop"); }), null);
  const confirmed = new URL(confirmedSearchStateHref(Object.fromEntries(params), "Philadelphia", "PA"), "https://example.com").searchParams;
  assert.equal(confirmed.get("q"), "Philadelphia, PA"); assert.equal(confirmed.get("population"), "Women");
  assert.equal(confirmed.get("mat"), "Methadone"); assert.equal(confirmed.get("insurance"), "Medicare");
  assert.equal(confirmed.has("marciNotice"), false); assert.equal(confirmed.has("confirmCity"), false); assert.equal(confirmed.has("cursor"), false);
  assert.equal(confirmed.get("parseVersion"), MARCI_PARSER_VERSION);
  assert.equal(await normalizeConnectedSearchQuery(Object.fromEntries(confirmed), async () => { throw new Error("No second model call needed"); }), null);
  for (const state of ["MA", "IL"]) assert.equal(new URL(confirmedSearchStateHref({}, "Springfield", state), "https://example.com").searchParams.get("q"), `Springfield, ${state}`);
  assert.throws(() => confirmedSearchStateHref({}, "Springfield", "ZZ"));
  const retained = new URL(confirmedSearchStateHref({ confirmationNotice: "clarify", searchKeywords: "Example Clinic", type: "continued_care" }, "Philadelphia", "PA"), "https://example.com").searchParams;
  assert.equal(retained.get("marciNotice"), "clarify"); assert.equal(retained.get("searchLocation"), "Philadelphia, PA"); assert.equal(retained.get("searchKeywords"), "Example Clinic");
  assert.equal(preserveReviewedConstraints(criteria, { ...criteria, location: "Philadelphia, PA" }).location, "Philadelphia");
  const named = createSearchInterpreter({ configured: () => true, catalog: async () => ({ sober_living: filters, continued_care: filters }), generate: async () => ({ ...emptySearch(), keywords: "Example House" }) });
  const provider = await named("Example House"); assert.equal(provider.mode !== "unavailable" && provider.stateRequired, false);
  console.log("City confirmation passed: no guessing, state choice, preserved filters/provider name, no parse loops and retained unsupported requirements.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
