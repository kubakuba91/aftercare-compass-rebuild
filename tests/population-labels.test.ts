import assert from "node:assert/strict";
import { test } from "node:test";
import { populationFilterValues, populationLabel, populationLabels, populationOptionChoices } from "../lib/population-labels";

const oldMen = "Gender-responsive (Men only)";
const oldWomen = "Gender-responsive (Women only)";

test("legacy population wording maps to the existing choices without duplicates", () => {
  assert.deepEqual(populationLabels([oldWomen, "Men", oldMen, "Women", "LGBTQ+"]), ["Women", "Men", "LGBTQ+"]);
  assert.equal(populationLabel("Gender‑responsive (Women only)"), "Women");
  assert.equal(populationLabel("Young Adults (18-25)"), "Young Adults (18-25)");
});

test("canonical filters include legacy listings and legacy URL filters include canonical listings", () => {
  for (const value of ["Men", oldMen]) {
    const filters = populationFilterValues([value], [oldWomen, "Men", oldMen, "Women"]);
    assert.ok(filters.includes("Men"));
    assert.ok(filters.includes(oldMen));
    assert.ok(!filters.includes(oldWomen));
    assert.ok(!filters.includes("Women"));
  }
});

test("editing a saved legacy selection preserves its raw value and bed-field key", () => {
  const selected = [oldMen];
  const choices = populationOptionChoices(["Men", oldMen, "Women", oldWomen], selected);
  assert.deepEqual(choices, [oldMen, "Women"]);
  assert.deepEqual(selected, [oldMen]);
  assert.deepEqual(populationOptionChoices(["Men", oldMen, "Women", oldWomen]), ["Men", "Women"]);
});
