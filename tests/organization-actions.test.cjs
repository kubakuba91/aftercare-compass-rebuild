const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
test(
  "reviewed transfers and admin grants use exact scope and resist replay",
  { skip: !process.env.ORG_TEST_LOCAL },
  async () => {
    assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1");
    const { prisma } = require("../lib/prisma.ts");
    const load = Module._load;
    let actor;
    const sent = [];
    Module._load = function (name, ...args) {
      if (name === "@/lib/protected-routing")
        return { getProtectedAppUser: async () => actor };
      if (name === "next/navigation")
        return {
          redirect: (url) => {
            throw Object.assign(new Error("redirect"), { url });
          },
        };
      if (name === "next/cache") return { revalidatePath() {} };
      if (name === "@/lib/email")
        return {
          escapeHtml: (s) => s,
          sendTransactionalEmail: async (m) => {
            sent.push(m);
            return { status: "sent" };
          },
        };
      return load.call(this, name, ...args);
    };
    const {
      manage,
    } = require("../app/dashboard/admin/organizations/actions.ts");
    const {
      preview,
      orgInclude,
      scope,
    } = require("../lib/organization-review-data.ts");
    Module._load = load;
    const key = crypto.randomUUID();
    const createUser = (role) =>
      prisma.user.create({
        data: {
          clerkUserId: key + role,
          email: key + role + "@example.org",
          emailVerified: true,
          role,
        },
      });
    actor = await createUser("system_admin");
    const user = await createUser("aftercare_manager");
    const org = async (name) =>
      prisma.organization.create({
        data: { name: key + name, type: "aftercare_sober_living" },
      });
    const a = await org("a"),
      b = await org("b");
    const program = async (orgId, n) =>
      prisma.aftercareProfile.create({
        data: {
          orgId,
          programName: "Test " + n,
          slug: key + n,
          streetAddress: n,
          city: "Example",
          state: "PA",
          publicCity: "Example",
          publicState: "PA",
          type: "sober_living",
          ownershipStatus: "unclaimed",
          status: "published",
        },
      });
    const p = await program(a.id, "one"),
      q = await program(b.id, "two");
    const read = () =>
      prisma.organization.findUniqueOrThrow({
        where: { id: a.id },
        include: orgInclude,
      });
    async function post(fields) {
      const form = new FormData();
      for (const [k, v] of Object.entries({
        org: a.id,
        note: "Verified",
        ...fields,
      }))
        form.set(k, v);
      try {
        await manage(form);
        assert.fail();
      } catch (e) {
        if (!e.url) throw e;
        return new URL(e.url, "https://example.org").searchParams.get(
          "message",
        );
      }
    }
    const stamp = (await preview(prisma, await read(), [q.id])).stamp;
    const move = { op: "move", stamp, profile: q.id };
    const admin = actor;
    actor = user;
    assert.equal(await post(move), null);
    actor = admin;
    assert.match(await post(move), /Moved 1/);
    assert.doesNotMatch(await post(move), /Moved 1/);
    const snapshot = scope(await read());
    assert.match(
      await post({
        op: "assign",
        email: user.email,
        profile: p.id,
        scope: snapshot,
      }),
      /Assignment ready/,
    );
    const r = await prisma.organizationAccessRequest.findFirstOrThrow({
      where: { orgId: a.id },
    });
    const approve = {
      op: "approve",
      request: r.id,
      scope: snapshot,
      authority: "on",
    };
    await post({ ...approve, profile: q.id });
    assert.equal(
      (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).orgId,
      null,
    );
    assert.match(await post({ ...approve, profile: p.id }), /emailed/);
    const final = await read();
    assert.equal(final.users[0].role, "aftercare_admin");
    assert.equal(
      final.profiles.find((x) => x.id === p.id).ownershipStatus,
      "claimed",
    );
    assert.equal(
      final.profiles.find((x) => x.id === q.id).ownershipStatus,
      "unclaimed",
    );
    await post({ ...approve, profile: p.id });
    assert.equal(sent.length, 1);
    await post({
      op: "directory",
      slug: key,
      name: "Example network",
      published: "on",
      scope: scope(final),
    });
    const directory = await prisma.organizationDirectory.findUniqueOrThrow({
      where: { orgId: a.id },
    });
    assert.equal(directory.published, true);
    assert.equal(directory.slug, key);
    const hidden = await program(a.id, "hidden");
    await prisma.aftercareProfile.update({
      where: { id: hidden.id },
      data: { status: "draft" },
    });
    console.log("Local directory", key);
    await prisma.$disconnect();
  },
);
