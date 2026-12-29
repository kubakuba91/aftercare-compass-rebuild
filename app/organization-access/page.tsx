import { directoryIndex } from "@/lib/directory-index";
import { publicDirectory } from "@/lib/public-organizations";
import { redirect, notFound } from "next/navigation";
import { getRequiredClerkIdentity } from "@/lib/current-user";
import { orgInclude, scope } from "@/lib/organization-review-data";
import { digest } from "@/lib/association-review";
import { prisma } from "@/lib/prisma";
import {
  assertInvitationAvailable,
  lockInvitations,
} from "@/lib/organization-invitations";
import Link from "next/link";

export default async function Access({
  searchParams,
}: {
  searchParams: Promise<{ slug?: string; token?: string; result?: string }>;
}) {
  const { slug, token, result } = await searchParams;
  const identity = await getRequiredClerkIdentity();
  if (!identity.emailVerified)
    return (
      <main className="p-10">Please verify your primary email first.</main>
    );
  if (result)
    return (
      <main className="mx-auto max-w-xl p-10">
        <h1 className="text-2xl">
          {result === "ok"
            ? "Submitted for staff review"
            : "Unable to submit this request"}
        </h1>
        <p>
          {result === "ok"
            ? "Access is granted only after approval."
            : "Check for a pending request, expired link or existing organization membership. Contact support for account transfers."}
        </p>
        <Link href="/contact">Contact support</Link>
      </main>
    );
  const invite = token
    ? await prisma.organizationAccessRequest.findFirst({
        where: {
          tokenHash: digest(token),
          email: identity.email,
          status: "invited",
          expiresAt: { gt: new Date() },
        },
      })
    : null;
  if (token && !invite)
    return (
      <main className="p-10">
        Invitation unavailable. Check the invited email or request a fresh link.
      </main>
    );
  if (!invite && !slug) notFound();
  const target =
    invite?.orgId ||
    (await directoryIndex()).find((d) => d.slug === slug)?.orgId;
  if (!target) notFound();
  const where = { id: target };
  const org = await prisma.organization.findFirst({
    where,
    include: orgInclude,
  });
  if (
    !org ||
    (!invite &&
      publicDirectory({
        ...org,
        _count: {
          profiles: org.profiles.filter((p) => p.status === "published").length,
        },
      })?.slug !== slug)
  )
    notFound();
  const orgId = org.id;
  const stamp = scope(org);
  const email = identity.email;
  async function submit(data: FormData) {
    "use server";
    const user = await getRequiredClerkIdentity();
    const details = String(data.get("details") || "")
      .trim()
      .slice(0, 1500);
    try {
      if (!details || !user.emailVerified || user.email !== email)
        throw Error();
      await prisma.$transaction(
        async (tx) => {
          await lockInvitations(tx);
          await assertInvitationAvailable(tx, [email], orgId);
          const current = await tx.organization.findFirst({
            where: { AND: [where, { id: orgId }] },
            include: orgInclude,
          });
          if (!current || scope(current) !== stamp) throw Error();
          const now = new Date();
          if (invite) {
            const saved = await tx.organizationAccessRequest.updateMany({
              where: {
                id: invite.id,
                tokenHash: invite.tokenHash,
                email,
                status: "invited",
                expiresAt: { gt: now },
                scope: stamp,
              },
              data: {
                clerkId: user.clerkUserId,
                details,
                status: "pending",
                tokenHash: null,
              },
            });
            if (saved.count !== 1) throw Error();
          } else {
            await tx.organizationAccessRequest.updateMany({
              where: {
                orgId: current.id,
                email,
                status: { in: ["invited", "pending"] },
                expiresAt: { lte: now },
              },
              data: { status: "expired", tokenHash: null },
            });
            await tx.organizationAccessRequest.create({
              data: {
                orgId: current.id,
                email,
                clerkId: user.clerkUserId,
                details,
                status: "pending",
                scope: stamp,
                profileIds: current.profiles
                  .filter(
                    (p) =>
                      p.status === "published" &&
                      p.ownershipStatus === "unclaimed" &&
                      !p.claimRequests.length,
                  )
                  .map((p) => p.id),
                expiresAt: new Date(Date.now() + 14 * 86400000),
              },
            });
          }
        },
        { isolationLevel: "Serializable" },
      );
    } catch {
      redirect("/organization-access?result=error");
    }
    redirect("/organization-access?result=ok");
  }
  return (
    <main className="mx-auto max-w-xl space-y-5 p-8">
      <h1 className="text-3xl font-bold">
        {org.directory?.published ? org.directory.displayName : org.name}
      </h1>
      <p>
        Request organization-wide administrator access as {email}. Staff will
        verify your authority before granting access to programs and team
        management.
      </p>
      <form action={submit}>
        <label>
          Your role and relationship to this provider. Include business
          information only.
          <textarea
            className="my-4 block w-full rounded-xl border p-3"
            name="details"
            required
            maxLength={1500}
          />
        </label>
        <button className="rounded-full bg-teal-800 px-5 py-3 text-white">
          Submit for review
        </button>
      </form>
    </main>
  );
}
