// Run after Next builds successfully. Never migrate a preview or unrelated project.
const { PrismaClient } = require("@prisma/client");
const { execFileSync } = require("node:child_process");
const { readdirSync } = require("node:fs");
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
    const pending = readdirSync("prisma/migrations", {
      withFileTypes: true,
    }).filter((entry) => entry.isDirectory() && !applied.has(entry.name));
    if (
      history.some((row) => !row.finished_at) ||
      pending.some((entry) => needsUpgrade && !allowed.has(entry.name))
    ) {
      throw new Error("Unexpected migration history");
    }
    if (needsUpgrade) {
      execFileSync(
        process.execPath,
        ["node_modules/.bin/prisma", "migrate", "deploy"],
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
      error.code || error.name,
    );
    process.exitCode = 1;
  });
}
module.exports = release;
