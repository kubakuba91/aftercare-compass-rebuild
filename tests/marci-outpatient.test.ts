import assert from "node:assert/strict";
import test from "node:test";
import { emptySearch } from "../lib/marci/search";
import {
  preserveReviewedConstraints,
  schemaForCatalog,
} from "../lib/marci/interpret";
import {
  groundedTreatmentSchema,
  resolveTreatmentChoices,
} from "../lib/marci/treatment-choices";

const counseling = "Outpatient Counseling (ASAM 1.0)";
const intensive = "Intensive Outpatient — IOP (ASAM 2.1)";
const filters = {
  population: ["Women"],
  mat: [],
  amenity: [],
  insurance: ["Medicaid"],
  levelOfCare: [counseling, intensive],
};
const catalog = { sober_living: filters, continued_care: filters };
const schema = groundedTreatmentSchema(schemaForCatalog(catalog), catalog);
const base = {
  ...emptySearch(),
  type: "continued_care" as const,
  location: "Maryland",
  keywords: "Bloom Health Center",
  insurance: ["Medicaid"],
};
function parse(
  input: string,
  phrase: string,
  label: string | null = counseling,
) {
  return resolveTreatmentChoices(
    input,
    schema.parse({ ...base, levelOfCare: [{ label, phrase }] }),
  );
}

test("model-classified broad requests preserve other constraints on both passes", () => {
  for (const phrase of [
    "outpatient",
    "Outpatient care",
    "out-patient services",
    "outpatient treatment programs",
  ]) {
    const input =
      "Bloom Health Center " + phrase + " in Maryland accepting Medicaid";
    const parsed = parse(input, phrase, null);
    assert.deepEqual(preserveReviewedConstraints(parsed, base), base);
    assert.deepEqual(preserveReviewedConstraints(base, parsed), base);
  }
});
test("explicit requests retain the original catalog label", () => {
  for (const [phrase, label] of [
    ["outpatient counseling", counseling],
    ["IOP", intensive],
    ["intensive outpatient", intensive],
    ["ASAM 2.1", intensive],
  ]) {
    const parsed = parse("Maryland " + phrase, phrase, label);
    assert.deepEqual(parsed.levelOfCare, [label]);
    assert.equal(
      preserveReviewedConstraints(parsed, base).needsClarification,
      true,
    );
  }
});
test("invented evidence cannot add a filter", () => {
  const parsed = parse("outpatient in Maryland", "outpatient counseling");
  assert.deepEqual(parsed.levelOfCare, []);
  assert.equal(parsed.needsClarification, true);
});
