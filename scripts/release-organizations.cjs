// Run after Next builds successfully. Never migrate a preview or unrelated project.
const { PrismaClient } = require("@prisma/client");
const { execFileSync } = require("node:child_process");
const { cpSync, mkdtempSync } = require("node:fs");
const allowed = new Set([
  "20261228190000_organization_review",
  "20261228190500_directory_proposal",
]);

async function release() {
  const db = new PrismaClient();
  try {
    const history =
      await db.$queryRaw`SELECT migration_name, finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL`;
    const applied = new Set(history.map((row) => row.migration_name));
    const needsUpgrade = [...allowed].some((name) => !applied.has(name));
    if (history.some((row) => !row.finished_at)) {
      console.error("Unresolved migration failure");
      throw new Error();
    }
    if (needsUpgrade) {
      // Check provider tables and isolate these additive migrations from any legacy drift.
      await db.$queryRaw`SELECT o.id, p."orgId", p."ownershipStatus" FROM "Organization" o JOIN "AftercareProfile" p ON o.id = p."orgId" LIMIT 0`;
      const dir = mkdtempSync(
        require("node:path").join(require("node:os").tmpdir(), "org-release-"),
      );
      for (const path of [
        "schema.prisma",
        "migrations/migration_lock.toml",
        ...Array.from(allowed, (name) => "migrations/" + name),
      ]) {
        cpSync("prisma/" + path, dir + "/" + path, { recursive: true });
      }
      console.log("Applying isolated organization migrations");
      execFileSync(
        process.execPath,
        [
          "node_modules/.bin/prisma",
          "migrate",
          "deploy",
          "--schema",
          dir + "/schema.prisma",
        ],
        { stdio: "pipe" },
      );
    }
    const tables =
      await db.$queryRaw`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
      AND relrowsecurity AND relname IN ('OrganizationDirectory','DirectoryProposal','AssociationReview','OrganizationAccessRequest')`;
    if (tables.length !== 4) throw new Error("Missing tables or RLS");
    console.log("Organization schema verified");
  } finally {
    await db.$disconnect();
  }
}

if (
  require.main === module &&
  process.env.VERCEL_ENV === "production" &&
  process.env.VERCEL_GIT_COMMIT_REF === "main" &&
  (process.env.VERCEL_PROJECT_ID === "prj_GPswh3DeBANjGE5UZeaShG7oJyOq" ||
    [
      "www.aftercarecompass.com",
      "aftercarecompass.com",
      "aftercare-compass-production.vercel.app",
    ].includes(process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    (!process.env.VERCEL_PROJECT_ID &&
      process.env.NEXT_PUBLIC_SUPABASE_URL?.includes(
        "pjkpziaotuzrjdzkrwua.supabase.co",
      )))
) {
  release().catch((error) => {
    console.error(
      "Organization schema verification failed",
      error.code ||
        String(error.stderr || "").match(/P[0-9]{4}/)?.[0] ||
        error.name,
    );
    process.exitCode = 1;
  });
}
module.exports = release;
