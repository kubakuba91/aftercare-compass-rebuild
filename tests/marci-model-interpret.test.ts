import assert from "node:assert/strict";
import { createSearchInterpreter, preserveReviewedConstraints, interpretationCatalog, schemaForCatalog, type SearchCatalog } from "../lib/marci/interpret";
import { emptySearch } from "../lib/marci/search";
import { interpretationParams } from "../lib/marci/interpretation-params";

const base = { population: ["Men", "Women", "Co-ed"], mat: ["Methadone"], insurance: ["Medicaid"], amenity: ["Pet Friendly"], levelOfCare: [] };
const catalog: SearchCatalog = { sober_living: base, continued_care: { ...base, amenity: [], levelOfCare: ["Intensive Outpatient — IOP (ASAM 2.1)"] } };
async function main() {
  const normalized = interpretationCatalog({ ...catalog, sober_living: { ...base, levelOfCare: ["Sober Living", "Outpatient"] } });
  assert.deepEqual(normalized.sober_living.levelOfCare, ["Outpatient"]);
  assert.deepEqual(normalized.continued_care.levelOfCare, catalog.continued_care.levelOfCare);
  assert.deepEqual(catalog.sober_living.levelOfCare, []);
  const input = "A completely new paraphrase the application has never seen";
  let seen = "";
  const interpret = createSearchInterpreter({ configured: () => true, catalog: async () => catalog, generate: async (text, choices) => { seen = text; assert.deepEqual(choices, catalog); return { ...emptySearch(), location: "New Jersey", amenity: ["Pet Friendly"] }; } });
  const result = await interpret(input);
  assert.equal(seen, input);
  assert.equal(result.mode, "marci");
  assert.deepEqual(result.criteria.amenity, ["Pet Friendly"]);
  // New catalog labels work without adding application phrase aliases.
  const future = { ...catalog, sober_living: { ...base, amenity: ["Companion animals welcome"] } };
  const fresh = createSearchInterpreter({ configured: () => true, catalog: async () => future, generate: async () => ({ ...emptySearch(), amenity: ["Companion animals welcome"] }) });
  assert.equal((await fresh(input)).mode, "marci");
  assert.equal(schemaForCatalog(catalog).safeParse({ ...emptySearch(), amenity: ["Invented option"] }).success, false);
  for (const output of [
    { ...emptySearch(), type: "continued_care", amenity: ["Pet Friendly"] },
    { ...emptySearch(), unappliedRequirements: ["An exclusion the available filters cannot express"] },
    { ...emptySearch(), insuranceAny: true, insurance: ["Medicaid"] },
    { ...emptySearch(), needsClarification: true }
  ]) {
    const handler = createSearchInterpreter({ configured: () => true, catalog: async () => catalog, generate: async () => output });
    const parsed = await handler(input);
    assert.ok(parsed.mode !== "unavailable");
    assert.equal(parsed.criteria.needsClarification, true);
  }
  for (const type of ["sober_living", "continued_care"] as const) {
    for (const city of ["Philadelphia", "Springfield"]) {
      const criteria = { ...emptySearch(), type, location: city, population: ["Women"], matAny: true };
      const handler = createSearchInterpreter({ configured: () => true, catalog: async () => catalog, generate: async () => criteria });
      const parsed = await handler(city, type);
      assert.ok(parsed.mode !== "unavailable");
      assert.equal(parsed.criteria.needsClarification, false);
      const params = interpretationParams(parsed, city, new URLSearchParams());
      assert.equal(params.get("searchLocation"), city);
      assert.equal(params.get("population"), "Women");
      assert.equal(params.get("matAny"), "yes");
      assert.equal(params.has("marciNotice"), false);
      assert.equal(preserveReviewedConstraints(criteria, { ...criteria, location: `${city}, PA` }).needsClarification, true);
      assert.equal(preserveReviewedConstraints(criteria, { ...criteria, location: "" }).needsClarification, true);
    }
  }
  for (const type of ["sober_living", "continued_care"]) {
    const criteria = { ...emptySearch(), location: "Philadelphia", population: ["Women"], matAny: true };
    const params = interpretationParams({ mode: "marci", criteria }, "Philadelphia women MAT accepted", new URLSearchParams({ type }));
    assert.equal(params.get("type"), type);
    assert.equal(params.get("matAny"), "yes");
    assert.equal(params.get("population"), "Women");
    assert.equal(params.get("searchLocation"), "Philadelphia");
  }
  for (const failure of ["model", "catalog", "invalid"] as const) {
    const handler = createSearchInterpreter({ configured: () => true, catalog: async () => { if (failure === "catalog") throw Error(); return catalog; }, generate: async () => { if (failure === "model") throw Error(); return { ...emptySearch(), amenity: ["Invented option"] }; } });
    assert.equal((await handler(input)).mode, "unavailable");
  }
  const constrained = { ...emptySearch(), location: "Gwynn Oak, MD", type: "continued_care" as const, mat: ["Methadone"] };
  assert.equal(preserveReviewedConstraints(constrained, { ...constrained, location: "Maryland" }).needsClarification, true);
  assert.equal(preserveReviewedConstraints(constrained, { ...constrained, mat: [] }).needsClarification, true);
  assert.equal(preserveReviewedConstraints(constrained, constrained).needsClarification, false);
  assert.equal(preserveReviewedConstraints({ ...constrained, location: "Maryland" }, constrained).needsClarification, false);
  let calls = 0;
  const offline = createSearchInterpreter({ configured: () => false, catalog: async () => { calls++; return catalog; }, generate: async () => { calls++; return emptySearch(); } });
  const unavailable = await offline(input);
  assert.equal(unavailable.mode, "unavailable"); assert.equal(calls, 0);
  const params = interpretationParams(unavailable, input, new URLSearchParams("population=Men&cursor=old"));
  assert.equal(params.get("q"), input); assert.equal(params.get("population"), "Men");
  assert.equal(params.get("marciNotice"), "unavailable"); assert.equal(params.has("cursor"), false);
  assert.equal((await offline("")).mode, "structured");
  console.log("GPT interpreter passed: live catalog, exact labels, per-type validation, unmet requirements, dynamic new options and explicit failure without a phrase-rule fallback.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
