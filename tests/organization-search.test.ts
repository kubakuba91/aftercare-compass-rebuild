import assert from "node:assert/strict";
import { test } from "node:test";
import {
  automaticSlug,
  groupResults,
  matchingPlaces,
  publicDirectory,
  type Provider,
} from "../lib/public-organizations";
const group: Provider = {
  name: "Example Health",
  type: "aftercare_continued_care",
  id: "one",
  _count: { profiles: 28 },
  directory: null,
};
const matches = Array.from({ length: 28 }, (_, id) => ({
  id,
  organization: group,
}));
test("only real providers with multiple published locations get automatic pages", () => {
  assert.ok(publicDirectory(group));
  for (const org of [
    { ...group, type: "referent" },
    { ...group, id: "system-unclaimed-md" },
    { ...group, _count: { profiles: 1 } },
    { ...group, _count: { profiles: 0 } },
  ])
    assert.equal(publicDirectory(org), null);
  assert.notEqual(automaticSlug(group), automaticSlug({ ...group, id: "two" }));
  assert.equal(
    automaticSlug(group),
    automaticSlug({ ...group, _count: { profiles: 2 } } as Provider),
  );
});
test("group before pagination, retain ranked position, matching pins and single-location matches", () => {
  const single = {
    id: 29,
    organization: { ...group, id: "single", _count: { profiles: 1 } },
  };
  const ranked = [matches[5], single, ...matches.filter((p) => p.id !== 5)];
  const results = groupResults(ranked);
  assert.equal(results.length, 2);
  assert.equal(results[0].first.id, 5);
  assert.equal(results[0].members.length, 28);
  assert.equal(results[1].first, single);
  assert.equal(results[0].directory?.displayName, group.name);
  const [local] = groupResults([matches[3]]);
  assert.equal(local.directory, null);
  assert.equal(local.first, matches[3]);
  assert.equal(publicDirectory(local.first.organization)?.displayName, group.name);
  assert.equal(
    groupResults(
      matches.map((m) => ({
        ...m,
        organization: { ...group, id: "system-unclaimed-va" },
      })),
    ).length,
    28,
  );
});
test("hidden directories never split a provider into multiple results", () => {
  const page = {
    ...publicDirectory(group)!,
    slug: "custom",
    displayName: "Custom name",
  };
  for (const directory of [{ ...page, published: false }, page]) {
    const organization = { ...group, directory };
    assert.equal(
      groupResults(matches.map((m) => ({ ...m, organization }))).length,
      1,
    );
    assert.equal(
      publicDirectory(organization)?.slug,
      directory.published ? "custom" : undefined,
    );
  }
  assert.equal(
    publicDirectory({ ...group, directory: page, _count: { profiles: 0 } }),
    null,
  );
});
test("organization results label the matching cities, including multiple offices in one city", () => {
  const md = { publicCity: "Baltimore", publicState: "MD" };
  const va = { publicCity: "Alexandria", publicState: "VA" };
  assert.equal(matchingPlaces([md, md]), "Baltimore, MD");
  assert.equal(matchingPlaces([md, va, md]), "Alexandria, VA · Baltimore, MD");
  assert.equal(
    matchingPlaces([va, { ...va, publicState: "LA" }]),
    "Alexandria, LA · Alexandria, VA",
  );
  assert.equal(matchingPlaces([]), "Virtual care");
});
