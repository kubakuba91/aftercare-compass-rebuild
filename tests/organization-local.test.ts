import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { preview, orgInclude, scope } from "../lib/organization-review-data";
import { suggestions } from "../lib/association-review";
import { selection } from "../lib/organization-review-data";
test(
  "local database: inventory moves, duplicate address and stale review",
  { skip: !process.env.ORG_TEST_LOCAL },
  async () => {
    assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
    const rollback = new Error("rollback");
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const make = async (name: string) =>
          tx.organization.create({
            data: { type: "aftercare_sober_living", name },
          });
        const a = await make("Housing A"),
          b = await make("Housing B");
        const create = (orgId: string, streetAddress: string) =>
          tx.aftercareProfile.create({
            data: {
              orgId,
              streetAddress,
              city: "Example",
              state: "PA",
              publicCity: "Example",
              publicState: "PA",
              programName: "Same Homes - " + streetAddress,
              slug: orgId + streetAddress,
              type: "sober_living",
              ownershipStatus: "unclaimed",
              websiteUrl: "https://same.test",
            },
          });
        await create(a.id, "One");
        const p = await create(b.id, "Two");
        const get = () =>
          tx.organization.findUniqueOrThrow({
            where: { id: a.id },
            include: orgInclude,
          });
        const o = await get();
        const review = await preview(tx, o, [p.id]);
        assert.deepEqual(review.errors, []);
        assert.equal(
          suggestions(
            await tx.aftercareProfile.findMany({
              where: { orgId: { in: [a.id, b.id] } },
              select: selection(),
            }),
          ).length,
          1,
        );
        await tx.aftercareProfile.update({
          where: { id: p.id },
          data: { streetAddress: "One" },
        });
        const stale = await preview(tx, o, [p.id]);
        assert.ok(stale.errors.length);
        assert.notEqual(review.stamp, stale.stamp);
        await create(a.id, "Three");
        assert.notEqual(scope(o), scope(await get()));
        throw rollback;
      }),
      (e) => e === rollback,
    );
  },
);

test(
  "city filtering precedes provider grouping and preserves published totals",
  { skip: !process.env.ORG_TEST_LOCAL },
  async () => {
    assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
    const { parseSearchLocation, searchLocationWhere } =
      await import("../lib/search-location");
    const { affiliationSelect } = await import("../lib/directory-index");
    const { groupResults } = await import("../lib/public-organizations");
    const rollback = new Error("rollback");
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const orgIds: string[] = [];
        for (const [name, states] of [
          ["A", ["VA", "VA", "LA"]],
          ["B", ["VA", "MD"]],
        ] as const) {
          const org = await tx.organization.create({
            data: { name, type: "aftercare_continued_care" },
          });
          orgIds.push(org.id);
          await tx.aftercareProfile.createMany({
            data: [...states, "VA"].map((state, i) => {
              const city = state === "MD" ? "Annapolis" : "Alexandria";
              return {
                orgId: org.id,
                programName: name + i,
                streetAddress: i + " Main",
                slug: org.id + i,
                city,
                state,
                publicCity: city,
                publicState: state,
                type: "continued_care" as const,
                status:
                  i === states.length
                    ? ("draft" as const)
                    : ("published" as const),
              };
            }),
          });
        }
        const search = async (q: string) =>
          groupResults(
            await tx.aftercareProfile.findMany({
              where: {
                status: "published",
                orgId: { in: orgIds },
                ...searchLocationWhere(parseSearchLocation(q)!),
              },
              orderBy: { programName: "asc" },
              select: { organization: { select: affiliationSelect } },
            }),
          ).map((g) => [
            g.first.organization.name,
            g.directory ? "organization" : "location",
            g.members.length,
            g.first.organization._count.profiles,
          ]);
        assert.deepEqual(await search("Alexandria, VA"), [
          ["A", "organization", 2, 3],
          ["B", "location", 1, 2],
        ]);
        assert.deepEqual(await search("Alexandria, LA"), [["A", "location", 1, 3]]);
        assert.deepEqual(await search("Annapolis, MD"), [["B", "location", 1, 2]]);
        assert.deepEqual(await search("Richmond, VA"), []);
        throw rollback;
      }),
      (e) => e === rollback,
    );
  },
);
