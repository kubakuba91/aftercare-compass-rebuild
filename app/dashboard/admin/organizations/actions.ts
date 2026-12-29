"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  admin,
  root,
  orgInclude,
  scope,
  preview,
} from "@/lib/organization-review-data";
import { digest } from "@/lib/association-review";
import { providerImportMatchKey } from "@/lib/provider-csv-import";
import {
  assertInvitationAvailable,
  lockInvitations,
} from "@/lib/organization-invitations";
import { dashboardAppUrl } from "@/lib/app-urls";
import { sendTransactionalEmail, escapeHtml } from "@/lib/email";
import { slugify } from "@/lib/slug";
import {
  canManageAftercareProfile,
  getAftercareManagerLimit,
  isWithinPlanLimit,
} from "@/lib/feature-gates";

class Problem extends Error {}
function ensure(
  ok: unknown,
  msg = "Records changed. Review again.",
): asserts ok {
  if (!ok) throw new Problem(msg);
}
function url(v: string) {
  if (!v) return null;
  ensure(
    z.string().url().safeParse(v).success && v.startsWith("https://"),
    "Use HTTPS links.",
  );
  return v;
}
export async function manage(data: FormData) {
  const actor = await admin();
  const val = (k: string) => String(data.get(k) || "").trim();
  const op = val("op"),
    note = val("note").slice(0, 1500),
    ids = data.getAll("profile").map(String);
  let id = val("org"),
    message = "Saved.";
  let mail: { to: string; subject: string; text: string } | undefined;
  try {
    await prisma.$transaction(
      async (tx) => {
        ensure(
          await tx.user.findFirst({
            where: { id: actor.id, isActive: true, role: "system_admin" },
          }),
        );
        const audit = async (metadata: Record<string, string | string[]>) =>
          tx.adminAuditLog.create({
            data: {
              actorUserId: actor.id,
              action: "organization_" + op,
              entityType: "Organization",
              entityId: id || val("key"),
              metadata: { ...metadata, note },
            },
          });
        if (op === "create") {
          ensure(
            val("name") &&
              ["aftercare_sober_living", "aftercare_continued_care"].includes(
                val("type"),
              ),
          );
          ensure(
            !(await tx.organization.findFirst({
              where: { name: { equals: val("name"), mode: "insensitive" } },
            })),
            "An organization with that name exists.",
          );
          id = (
            await tx.organization.create({
              data: {
                name: val("name"),
                type:
                  val("type") === "aftercare_sober_living"
                    ? "aftercare_sober_living"
                    : "aftercare_continued_care",
              },
            })
          ).id;
          await audit({});
          return;
        }
        if (op === "review") {
          const fingerprint = val("key"),
            status = val("status");
          ensure(
            /^[a-f0-9]{64}$/.test(fingerprint) &&
              [
                "In review",
                "Needs verification",
                "Duplicate",
                "Dismissed",
                "Open",
              ].includes(status) &&
              note,
            "Choose an outcome and enter a reason.",
          );
          const fields = { status, note, reviewer: actor.id };
          await tx.associationReview.upsert({
            where: { fingerprint },
            create: { fingerprint, ...fields },
            update: fields,
          });
          await audit({ status, fingerprint });
          return;
        }
        const o = await tx.organization.findUnique({
          where: { id },
          include: orgInclude,
        });
        ensure(
          o && o.type !== "referent" && !o.id.startsWith("system-unclaimed-"),
          "System holding groups cannot be managed as providers.",
        );
        if (op === "move") {
          const check = await preview(tx, o, ids);
          ensure(note && val("stamp") === check.stamp);
          ensure(!check.errors.length, check.errors.join(" "));
          for (const p of check.rows)
            await tx.aftercareProfile.update({
              where: { id: p.id, orgId: p.orgId, updatedAt: p.updatedAt },
              data: {
                orgId: id,
                importMatchKey: p.importMatchKey
                  ? providerImportMatchKey(o.name, p.streetAddress!)
                  : null,
              },
            });
          await audit({
            profiles: check.rows.map((p) => p.id),
            sources: check.rows.map((p) => p.orgId),
          });
          message = "Moved " + ids.length + " programs to " + o.name + ".";
          return;
        }
        ensure(val("scope") === scope(o));
        if (op === "directory" || op === "discard") {
          const proposal = await tx.directoryProposal.findUnique({
            where: { orgId: id },
          });
          ensure((proposal?.updatedAt.toISOString() || "") === val("proposal"));
          if (proposal)
            await tx.directoryProposal.delete({
              where: { orgId: id, updatedAt: proposal.updatedAt },
            });
          if (op === "discard") {
            await audit({});
            return;
          }
        }
        if (op === "directory") {
          const slug = o.directory?.slug || slugify(val("slug"));
          ensure(slug && val("name"), "Enter a display name and slug.");
          const fields = {
            displayName: val("name"),
            description: val("description"),
            website: url(val("website")),
            logo: url(val("logo")),
            published: data.has("published"),
          };
          await tx.organizationDirectory.upsert({
            where: { orgId: id },
            create: { orgId: id, slug, ...fields },
            update: fields,
          });
          await audit({
            slug,
            visibility: fields.published ? "public" : "private",
          });
          return;
        }
        await lockInvitations(tx);
        const now = new Date();
        if (op === "invite" || op === "assign") {
          const email = val("email").toLowerCase();
          ensure(z.string().email().safeParse(email), "Enter a valid email.");
          await assertInvitationAvailable(tx, [email], id);
          const user = await tx.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
          });
          ensure(
            !user ||
              (user.isActive &&
                user.role !== "system_admin" &&
                (!user.orgId || user.orgId === id)),
            "Account needs separate review.",
          );
          ensure(
            op !== "assign" || user?.emailVerified,
            "Select an existing verified account.",
          );
          ensure(
            ids.every((i) =>
              o.profiles.some(
                (p) =>
                  p.id === i &&
                  p.ownershipStatus === "unclaimed" &&
                  !p.claimRequests.length,
              ),
            ),
          );
          await tx.organizationAccessRequest.updateMany({
            where: {
              orgId: id,
              email,
              status: { in: ["pending", "invited"] },
              expiresAt: { lte: now },
            },
            data: { status: "expired", tokenHash: null },
          });
          ensure(
            !(await tx.organizationAccessRequest.findFirst({
              where: {
                orgId: id,
                email,
                createdAt: { gte: new Date(Date.now() - 3600000) },
                status: "invited",
              },
            })),
            "Wait an hour before resending.",
          );
          const token = randomBytes(32).toString("hex");
          const request = await tx.organizationAccessRequest.create({
            data: {
              orgId: id,
              email,
              scope: scope(o),
              profileIds: ids,
              details:
                op === "assign" ? "Staff assignment" : "Staff invitation",
              status: op === "assign" ? "pending" : "invited",
              clerkId: op === "assign" ? user!.clerkUserId : null,
              tokenHash: op === "invite" ? digest(token) : null,
              expiresAt: new Date(Date.now() + 7 * 86400000),
            },
          });
          if (op === "invite")
            mail = {
              to: email,
              subject: "Review access to " + o.name,
              text:
                "Sign in with this email within seven days to request administrator access to " +
                o.name +
                ". Staff approval is required. " +
                dashboardAppUrl("/organization-access?token=" + token),
            };
          else message = "Assignment ready for final review below.";
          await audit({ request: request.id, profiles: ids });
          return;
        }
        const r = await tx.organizationAccessRequest.findFirst({
          where: {
            id: val("request"),
            orgId: id,
            status: { in: ["pending", "invited"] },
          },
        });
        ensure(
          r && note && ["approve", "reject", "revoke"].includes(op),
          "Review the request and record a reason.",
        );
        if (op === "approve") {
          ensure(
            r.status === "pending" &&
              r.clerkId &&
              r.expiresAt > now &&
              r.scope === scope(o),
            "Expired or changed roster. Revoke and request again.",
          );
          ensure(
            data.has("authority") && ids.every((i) => r.profileIds.includes(i)),
            "Verify organization-wide authority.",
          );
          await assertInvitationAvailable(tx, [r.email], id);
          const existing = await tx.user.findUnique({
            where: { clerkUserId: r.clerkId },
          });
          ensure(
            !existing ||
              (existing.isActive &&
                existing.email.toLowerCase() === r.email &&
                existing.role !== "system_admin" &&
                (!existing.orgId || existing.orgId === id)),
            "Account needs manual review.",
          );
          ensure(
            canManageAftercareProfile(o),
            "Check subscription eligibility first.",
          );
          if (existing?.orgId !== id) {
            ensure(
              isWithinPlanLimit(
                getAftercareManagerLimit(o),
                o.users.filter((user) => user.isActive).length +
                  o.invites.length,
                1,
              ),
              "Organization manager limit reached. Review active users and pending invitations.",
            );
          }
          const u = await tx.user.upsert({
            where: { clerkUserId: r.clerkId },
            create: {
              clerkUserId: r.clerkId,
              email: r.email,
              emailVerified: true,
              emailVerifiedAt: now,
              orgId: id,
              role: "aftercare_admin",
            },
            update: { orgId: id, role: "aftercare_admin" },
          });
          for (const pid of ids) {
            const p = o.profiles.find((x) => x.id === pid);
            ensure(
              p && p.ownershipStatus === "unclaimed" && !p.claimRequests.length,
            );
            await tx.aftercareProfile.update({
              where: { id: pid, orgId: id, updatedAt: p.updatedAt },
              data: {
                ownershipStatus: "claimed",
                claimedByUserId: u.id,
                claimedAt: now,
                verificationTier: Math.max(2, p.verificationTier),
              },
            });
          }
        }
        const status =
          op === "approve"
            ? "approved"
            : op === "reject"
              ? "rejected"
              : "revoked";
        await tx.organizationAccessRequest.update({
          where: { id: r.id, status: r.status },
          data: { status, tokenHash: null },
        });
        await audit({ request: r.id, profiles: ids });
        mail = {
          to: r.email,
          subject: "Organization access update",
          text:
            "Your administrator request for " +
            o.name +
            " was " +
            status +
            "." +
            (op === "approve"
              ? " " + dashboardAppUrl("/dashboard/aftercare")
              : ""),
        };
      },
      { isolationLevel: "Serializable", timeout: 20000 },
    );
    if (mail) {
      const m = mail as { to: string; subject: string; text: string };
      const sent = await sendTransactionalEmail({
        ...m,
        html:
          "<p>" +
          escapeHtml(m.text) +
          "</p>" +
          (op === "invite"
            ? '<a href="' +
              escapeHtml(m.text.split(" ").at(-1)) +
              '">Review invitation</a>'
            : ""),
      }).catch(() => null);
      message =
        sent?.status === "sent"
          ? "Saved and emailed."
          : "Saved, but email delivery failed. Revoke any undelivered invitation before retrying.";
    }
    revalidatePath("/", "layout");
  } catch (e) {
    message =
      e instanceof Problem
        ? e.message
        : "Unable to save. Check for duplicate records, account conflicts or concurrent changes.";
  }
  redirect(
    root +
      "?" +
      new URLSearchParams({
        org: id,
        message,
        group: op === "create" ? val("group") : "",
      }),
  );
}
