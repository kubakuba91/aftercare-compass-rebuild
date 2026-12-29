import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestions, blocked, version } from "../lib/association-review";
import { organizationReturnPath } from "../lib/claim-return-path";
const row = (id: string, orgId = id) => ({
  id,
  orgId,
  organization: { name: id },
  programName: "Program " + id,
  websiteUrl: "https://www.operator.org/" + id,
  admissionsContactPhone: "(202) 555-0100",
  admissionsContactEmail: null,
  updatedAt: new Date(0),
});
test("exclude same org and one-field matches; avoid transitive groups", () => {
  const a = row("a"),
    b = row("b"),
    c = {
      ...row("c"),
      admissionsContactPhone: null,
      programName: b.programName,
    };
  assert.equal(suggestions([a, row("b", "a")]).length, 0);
  assert.equal(suggestions([a, c]).length, 0);
  assert.deepEqual(
    suggestions([a, b, c]).map((g) => g.profiles.map((p) => p.id)),
    [
      ["a", "b"],
      ["b", "c"],
    ],
  );
  assert.equal(version([a, b]), version([b, a]));
  assert.notEqual(version([a]), version([{ ...a, updatedAt: new Date(1) }]));
});
test("prevent moves with history or existing access", () => {
  const p = {
    ownershipStatus: "unclaimed",
    telehealthMode: null,
    _count: { leads: 0 },
    organization: {
      stripeSubscriptionId: null,
      _count: { users: 0, invites: 0, accessRequests: 0 },
    },
  };
  assert.equal(blocked(p), "");
  assert.ok(blocked({ ...p, _count: { leads: 1 } }));
  assert.ok(blocked({ ...p, ownershipStatus: "claim_pending" }));
  assert.ok(
    blocked({
      ...p,
      organization: {
        ...p.organization,
        _count: { ...p.organization._count, users: 1 },
      },
    }),
  );
});
test("only relative organization return URLs survive login", () => {
  const path = "/organization-access?token=" + "a".repeat(64);
  assert.equal(organizationReturnPath(path), path);
  for (const s of [
    "//example.com" + path,
    path + "&next=//example.com",
    "/organization-access?slug=../admin",
  ])
    assert.equal(organizationReturnPath(s), null);
});
test("shared inventory can suggest a group without resurfacing on unrelated edits", () => {
  const a = row("a", "system-unclaimed-pa"),
    b = row("b", a.orgId);
  const groups = suggestions([a, b]);
  assert.equal(groups.length, 1);
  assert.equal(
    groups[0].fingerprint,
    suggestions([b, { ...a, updatedAt: new Date(1000) }])[0].fingerprint,
  );
  assert.notEqual(
    groups[0].fingerprint,
    suggestions([b, { ...a, orgId: "provider" }])[0].fingerprint,
  );
});
