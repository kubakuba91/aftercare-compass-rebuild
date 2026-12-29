import { Prisma } from "@prisma/client";
import { getProtectedAppUser } from "@/lib/protected-routing";
import { redirect } from "next/navigation";
export const root = "/dashboard/admin/organizations";
export async function admin() {
  const u = await getProtectedAppUser(root);
  if (u.role !== "system_admin" || !u.isActive) redirect("/dashboard");
  return u;
}
export const pending = {
  status: { in: ["invited", "pending"] },
  expiresAt: { gt: new Date(0) },
};
export const roster = {
  select: {
    id: true,
    updatedAt: true,
    programName: true,
    ownershipStatus: true,
    status: true,
    type: true,
    telehealthMode: true,
    streetAddress: true,
    city: true,
    state: true,
    verificationTier: true,
    claimRequests: { where: { status: "pending" }, select: { id: true } },
  },
  orderBy: { programName: "asc" },
} satisfies Prisma.AftercareProfileFindManyArgs;
export const orgInclude = {
  profiles: roster,
  users: {
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      updatedAt: true,
    },
  },
  directory: true,
  invites: {
    where: { status: "pending" },
    select: { id: true, updatedAt: true },
  },
} satisfies Prisma.OrganizationInclude;
export function selection() {
  return {
    id: true,
    orgId: true,
    programName: true,
    slug: true,
    streetAddress: true,
    city: true,
    state: true,
    status: true,
    ownershipStatus: true,
    type: true,
    telehealthMode: true,
    importMatchKey: true,
    updatedAt: true,
    websiteUrl: true,
    admissionsContactEmail: true,
    admissionsContactPhone: true,
    organization: {
      select: {
        name: true,
        updatedAt: true,
        stripeSubscriptionId: true,
        subscriptionPlan: true,
        _count: {
          select: {
            profiles: true,
            users: true,
            invites: { where: { status: "pending" } },
            accessRequests: {
              where: { ...pending, expiresAt: { gt: new Date() } },
            },
          },
        },
      },
    },
    _count: {
      select: {
        referrals: true,
        leads: true,
        phoneScreeningAppointments: true,
        availabilitySmsChecks: true,
        managerAssignments: true,
        inviteAssignments: true,
        adminReviews: true,
        certifications: true,
        phoneScreeningWindows: true,
        claimRequests: { where: { status: "pending" } },
        claimOutreaches: { where: { expiresAt: { gt: new Date() } } },
      },
    },
  } satisfies Prisma.AftercareProfileSelect;
}
import { version, digest, blocked } from "./association-review";
import { getAftercareProfileLimit, isWithinPlanLimit } from "./feature-gates";
export type Org = Prisma.OrganizationGetPayload<{ include: typeof orgInclude }>;
export const scope = (o: Org) =>
  digest(
    version([o, ...o.users, ...o.invites, ...o.profiles]) +
      JSON.stringify(o.directory),
  );
export async function preview(
  tx: Prisma.TransactionClient,
  org: Org,
  ids: string[],
) {
  const rows = await tx.aftercareProfile.findMany({
    where: { id: { in: ids } },
    select: selection(),
    orderBy: { id: "asc" },
  });
  const errors = new Set<string>();
  if (!ids.length || rows.length !== ids.length)
    errors.add("Choose distinct existing programs.");
  const inventoryOnly =
    !org.users.length &&
    !org.invites.length &&
    !org.stripeSubscriptionId &&
    org.profiles.every((p) => p.ownershipStatus === "unclaimed");
  if (
    !inventoryOnly &&
    !isWithinPlanLimit(
      getAftercareProfileLimit(org),
      org.profiles.length,
      rows.length,
    )
  )
    errors.add("Destination plan limit exceeded.");
  if (
    org.subscriptionPlan?.startsWith("virtual_") ||
    org.profiles.some((p) => p.telehealthMode === "Virtual only")
  )
    errors.add("Virtual organization requires separate review.");
  const seen = new Set<string>();
  for (const p of [...org.profiles, ...rows]) {
    const key = [p.streetAddress, p.city, p.state]
      .join("")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if ("orgId" in p) {
      if (p.orgId === org.id || org.type !== "aftercare_" + p.type)
        errors.add("Already associated or incompatible type.");
      if (!p.streetAddress || seen.has(key))
        errors.add("Resolve missing or overlapping addresses first.");
      const reason = blocked(p);
      if (reason) errors.add(p.programName + " — " + reason);
    }
    seen.add(key);
  }
  return {
    rows,
    errors: [...errors],
    stamp: digest(
      scope(org) +
        version(rows) +
        JSON.stringify(
          rows.map((p) => [p.orgId, p.organization.updatedAt, p._count]),
        ),
    ),
  };
}
