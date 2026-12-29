import { Selection } from "./selection";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  admin,
  root,
  selection,
  orgInclude,
  scope,
  preview,
} from "@/lib/organization-review-data";
import { suggestions, blocked } from "@/lib/association-review";
import { automaticSlug, publicDirectory } from "@/lib/public-organizations";
import { manage } from "./actions";
import "./review.css";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const actor = await admin();
  const query = await searchParams;
  const get = (k: string) => (typeof query[k] === "string" ? query[k] : "");
  const id = get("org"),
    q = get("q").trim().toLowerCase(),
    status = get("status");
  const selected = [query.profile || []].flat();
  const org = id
    ? await prisma.organization.findFirst({
        where: { id, type: { not: "referent" } },
        include: orgInclude,
      })
    : null;
  if (id && (!org || id.startsWith("system-unclaimed-"))) notFound();
  const requests = await prisma.organizationAccessRequest.findMany({
    where: { orgId: id || undefined, status: { in: ["pending", "invited"] } },
    include: { organization: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  const proposals = await prisma.directoryProposal.findMany({
    where: { orgId: id || undefined },
    include: { organization: { select: { name: true } } },
  });
  const proposed = org ? proposals[0] : undefined;
  const dir = org?.directory;
  const draft = proposed || dir;
  const fields = org ? (
    <>
      <input type="hidden" name="org" value={id} />
      <input type="hidden" name="scope" value={scope(org)} />
    </>
  ) : null;
  const roster = org?.profiles || [];
  const livePage =
    org &&
    publicDirectory({
      ...org,
      _count: {
        profiles: roster.filter((p) => p.status === "published").length,
      },
    });
  const pick = (allowed?: string[]) =>
    roster
      .filter(
        (p) =>
          p.ownershipStatus === "unclaimed" &&
          !p.claimRequests.length &&
          (!allowed || allowed.includes(p.id)),
      )
      .map((p) => (
        <label key={p.id}>
          <input
            type="checkbox"
            name="profile"
            value={p.id}
            defaultChecked={!!allowed}
          />{" "}
          {p.programName} · {p.city}, {p.state}
        </label>
      ));
  const check =
    org && selected.length ? await preview(prisma, org, selected) : null;
  const profiles =
    org && !get("group")
      ? []
      : await prisma.aftercareProfile.findMany({
          select: {
            id: true,
            orgId: true,
            programName: true,
            streetAddress: true,
            city: true,
            state: true,
            type: true,
            status: true,
            ownershipStatus: true,
            updatedAt: true,
            admissionsContactPhone: true,
            admissionsContactEmail: true,
            websiteUrl: true,
            organization: { select: { name: true } },
          },
          orderBy: { programName: "asc" },
        });
  const reviews = new Map(
    (await prisma.associationReview.findMany()).map((r) => [r.fingerprint, r]),
  );
  const groups = suggestions(profiles);
  const group = groups.find((g) => g.fingerprint === get("group"));
  const list =
    (group
      ? await prisma.aftercareProfile.findMany({
          where: { id: { in: group.profiles.map((p) => p.id) } },
          select: selection(),
          orderBy: { programName: "asc" },
        })
      : null) ??
    (org && q
      ? await prisma.aftercareProfile.findMany({
          where: {
            OR: ["programName", "city", "streetAddress", "slug", "id"].map(
              (field) => ({ [field]: { contains: q, mode: "insensitive" } }),
            ),
          },
          take: 100,
          select: selection(),
        })
      : []);
  const history = org
    ? await prisma.adminAuditLog.findMany({
        where: { entityId: id, entityType: "Organization" },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
    : [];
  return (
    <main className="orgdesk">
      <Link href="/dashboard/admin?tab=organizations">← Organizations</Link> ·{" "}
      <Link href={root}>Suggested associations</Link>
      <h1>{org?.name || "Suggested associations"}</h1>
      {get("message") && <aside role="status">{get("message")}</aside>}
      {org && (
        <>
          <p>
            {id} · {org.subscriptionPlan || "Free"} · {roster.length} programs ·{" "}
            {roster.filter((p) => p.status === "published").length} published
          </p>
          <details>
            <summary>Programs and team access</summary>
            {org.users.map((u) => (
              <p key={u.id}>
                {u.email} · {u.role} {u.isActive ? "" : "(inactive)"}
              </p>
            ))}
            {roster.map((p) => (
              <p key={p.id}>
                {p.programName} · {p.city}, {p.state} · {p.status} ·{" "}
                {p.ownershipStatus}
              </p>
            ))}
          </details>
        </>
      )}
      {!org && !!proposals.length && (
        <section>
          <h2>Public edits awaiting review</h2>
          {proposals.map((p) => (
            <p key={p.orgId}>
              <Link href={root + "?org=" + p.orgId}>{p.organization.name}</Link>
            </p>
          ))}
        </section>
      )}
      {!!requests.length && (
        <section>
          <h2>Access requests and invitations</h2>
          {requests.map((r) =>
            org ? (
              <form key={r.id} action={manage}>
                {fields}
                <input name="request" type="hidden" value={r.id} />
                <strong>
                  {r.email} · {r.expiresAt <= new Date() ? "Expired" : r.status}
                </strong>
                <p>{r.details}</p>
                {r.status === "pending" &&
                r.expiresAt > new Date() &&
                r.scope === scope(org) ? (
                  <>
                    <p>
                      Approve ownership for selected profiles. Admin access
                      covers the entire organization.
                    </p>
                    <Selection>{pick(r.profileIds)}</Selection>
                    <label>
                      <input name="authority" type="checkbox" /> I verified
                      authority over all {roster.length} programs and the
                      existing team.
                    </label>
                    <button name="op" value="approve">
                      Approve admin access
                    </button>
                    <button name="op" value="reject">
                      Reject
                    </button>
                  </>
                ) : (
                  <p>
                    {r.status === "pending"
                      ? "Roster changed or request expired. Revoke and review again."
                      : "Awaiting acceptance"}
                  </p>
                )}
                <input
                  required
                  name="note"
                  placeholder="Decision reason"
                  aria-label="Decision reason"
                />
                <button name="op" value="revoke">
                  Revoke
                </button>
              </form>
            ) : (
              <p key={r.id}>
                <Link href={root + "?org=" + r.orgId}>
                  {r.organization.name}
                </Link>{" "}
                · {r.email} · {r.status}
              </p>
            ),
          )}
        </section>
      )}
      {!org && (
        <details>
          <summary>Create organization</summary>
          <form action={manage}>
            <input
              type="hidden"
              name="group"
              value={group?.fingerprint || ""}
            />
            <input
              name="name"
              required
              placeholder="Organization name"
              aria-label="Organization name"
            />
            <select name="type" aria-label="Type">
              <option value="aftercare_sober_living">Sober living</option>
              <option value="aftercare_continued_care">Continued care</option>
            </select>
            <button name="op" value="create">
              Create
            </button>
          </form>
        </details>
      )}
      {get("group") && !group && (
        <aside>
          Suggestion changed. Return to the queue for current matches.
        </aside>
      )}
      {!org && !group && (
        <>
          <p>
            Live comparison of {profiles.length} profiles. Suggested sets may
            overlap. Verify the operator before moving any program.
          </p>
          <form>
            <input
              name="q"
              defaultValue={q}
              placeholder="Name, state, city or website"
              aria-label="Search"
            />
            <select
              name="status"
              defaultValue={status}
              aria-label="Review status"
            >
              {[
                "Active",
                "Open",
                "In review",
                "Needs verification",
                "Duplicate",
                "Dismissed",
                "Mine",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              name="kind"
              defaultValue={get("kind")}
              aria-label="Review flags"
            >
              {[
                "All",
                "Unclaimed",
                "Claimed",
                "Mixed types",
                "Unpublished",
                "Shared address",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <button>Filter</button>
          </form>
          {groups.map((g) => {
            const r = reviews.get(g.fingerprint),
              state = r?.status || "Open",
              ps = g.profiles;
            const flags = [
              ps.some((p) => p.ownershipStatus === "claimed")
                ? "Claimed"
                : ps.every((p) => p.ownershipStatus === "unclaimed")
                  ? "Unclaimed"
                  : "Pending",
              new Set(ps.map((p) => p.type)).size > 1 ? "Mixed types" : "",
              ps.some((p) => p.status !== "published") ? "Unpublished" : "",
              new Set(ps.map((p) => p.streetAddress?.toLowerCase() + p.city))
                .size < ps.length
                ? "Shared address"
                : "",
            ].filter(Boolean);
            if (
              (status === "Mine"
                ? r?.reviewer !== actor.id
                : !status || status === "Active"
                  ? state === "Dismissed"
                  : status !== state) ||
              (get("kind") &&
                get("kind") !== "All" &&
                !flags.includes(get("kind"))) ||
              !ps.some((p) =>
                [
                  p.programName,
                  p.organization.name,
                  p.websiteUrl,
                  p.state,
                  p.city,
                ]
                  .join(" ")
                  .toLowerCase()
                  .includes(q),
              )
            )
              return null;
            return (
              <section key={g.fingerprint}>
                <strong>{ps[0].organization.name}</strong> · {state}
                <p>
                  {ps.length} programs across{" "}
                  {new Set(ps.map((p) => p.orgId)).size} organizations ·{" "}
                  {[...new Set(ps.map((p) => p.state))].join(", ")}
                </p>
                <p>
                  Matches on {g.evidence.join(", ")} · {flags.join(" · ")}
                </p>
                <Link href={root + "?group=" + g.fingerprint}>
                  Review programs →
                </Link>
              </section>
            );
          })}
        </>
      )}
      {group && (
        <section>
          <h2>{group.profiles.length} matching programs</h2>
          <p>
            Shared {group.evidence.join(", ")}.{" "}
            {reviews.get(group.fingerprint)?.note}
          </p>
          <form action={manage}>
            <input name="key" type="hidden" value={group.fingerprint} />
            <select name="status" aria-label="Outcome">
              {[
                "In review",
                "Needs verification",
                "Duplicate",
                "Dismissed",
                "Open",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <input
              name="note"
              required
              placeholder="Review notes"
              aria-label="Review notes"
            />
            <button name="op" value="review">
              Save review
            </button>
          </form>
          <h2>Choose primary organization</h2>
          {[...new Map(list.map((p) => [p.orgId, p])).values()]
            .filter((p) => !p.orgId.startsWith("system-unclaimed-"))
            .map((p) => (
              <p key={p.orgId}>
                <Link
                  href={
                    root + "?org=" + p.orgId + "&group=" + group.fingerprint
                  }
                >
                  {p.organization.name}
                </Link>{" "}
                · {p.orgId} · {p.organization._count.users} users ·{" "}
                {p.organization._count.profiles} programs ·{" "}
                {p.organization.subscriptionPlan || "Free"}
              </p>
            ))}
        </section>
      )}
      {org && !group && (
        <form>
          <input type="hidden" name="org" value={id} />
          <input
            name="q"
            defaultValue={q}
            required
            placeholder="Find programs by name, address or ID"
            aria-label="Find programs"
          />
          <button>Find programs</button>
        </form>
      )}
      {!!list.length && (
        <form>
          <input name="org" type="hidden" value={id} />
          <input name="group" type="hidden" value={get("group")} />
          <input name="q" type="hidden" value={q} />
          <Selection key={id + q + get("group")}>
            {list.map((p) => {
              const reason =
                id === p.orgId
                  ? "Already here"
                  : org && org.type !== "aftercare_" + p.type
                    ? "Different program type"
                    : blocked(p);
              return (
                <label key={p.id}>
                  {org && (
                    <input
                      type="checkbox"
                      name="profile"
                      value={p.id}
                      disabled={!!reason}
                      defaultChecked={selected.includes(p.id)}
                    />
                  )}{" "}
                  {p.programName} · {p.streetAddress}, {p.city}, {p.state}
                  <br />
                  <small>
                    {p.organization.name} · {p.type} · {p.status} ·{" "}
                    {p.ownershipStatus} · {reason || "Review eligible"} · {p.id}
                  </small>
                </label>
              );
            })}
          </Selection>
          {org && <button>Preview selected moves</button>}
        </form>
      )}
      {check && org && (
        <section>
          <h2>Move review</h2>
          <p>
            Published programs at destination:{" "}
            {roster.filter((p) => p.status === "published").length} →{" "}
            {
              [...roster, ...check.rows].filter((p) => p.status === "published")
                .length
            }
          </p>
          {[...new Map(check.rows.map((p) => [p.orgId, p])).values()].map(
            (p) => (
              <p key={p.orgId}>
                {p.organization.name} · {p.orgId} ·{" "}
                {p.organization._count.profiles -
                  check.rows.filter((x) => x.orgId === p.orgId).length}{" "}
                programs remaining
              </p>
            ),
          )}
          {check.rows.map((p) => (
            <p key={p.id}>
              {p.programName} · {p.organization.name} → {org.name}
            </p>
          ))}
          <p>
            {roster.length} → {roster.length + check.rows.length} programs.
            Destination team (
            {org.users.map((u) => u.email).join(", ") || "none"}) gains access
            according to role. Published programs can appear on the destination
            page.
          </p>
          {check.errors.length ? (
            check.errors.map((e) => <aside key={e}>{e}</aside>)
          ) : (
            <form action={manage}>
              {fields}
              {selected.map((x) => (
                <input key={x} name="profile" type="hidden" value={x} />
              ))}
              <input name="stamp" type="hidden" value={check.stamp} />
              <input
                name="note"
                required
                aria-label="Verification"
                placeholder="How did you verify the operator?"
              />
              <button name="op" value="move">
                Move {selected.length} to {org.name}
              </button>
            </form>
          )}
        </section>
      )}
      {org && (
        <>
          <details>
            <summary>Invite or assign an organization admin</summary>
            <form action={manage}>
              {fields}
              <input
                type="email"
                name="email"
                required
                aria-label="Provider email"
                placeholder="Provider email"
              />
              <p>
                Choose unclaimed profiles for ownership review. Admin access
                includes every current and future program.
              </p>
              <Selection>{pick()}</Selection>
              <button name="op" value="invite">
                Send invitation
              </button>
              <button name="op" value="assign">
                Review existing user
              </button>
            </form>
          </details>
          <details>
            <summary>
              Public organization page{" "}
              {proposed ? "· Review provider edits" : ""}
            </summary>
            {proposed && (
              <aside>
                Provider proposal shown below. Current public copy:{" "}
                {dir?.displayName} · {dir?.description} · {dir?.website} ·{" "}
                {dir?.logo}
                <form action={manage}>
                  {fields}
                  <input
                    type="hidden"
                    name="proposal"
                    value={proposed.updatedAt.toISOString()}
                  />
                  <button name="op" value="discard">
                    Discard proposal
                  </button>
                </form>
              </aside>
            )}
            <form action={manage}>
              {fields}
              <input
                type="hidden"
                name="proposal"
                value={proposed?.updatedAt.toISOString() || ""}
              />
              <label>
                Display name
                <input
                  name="name"
                  required
                  defaultValue={draft?.displayName || org.name}
                />
              </label>
              <label>
                Permanent slug
                <input
                  name="slug"
                  readOnly={!!dir}
                  defaultValue={dir?.slug || automaticSlug(org)}
                />
              </label>
              <label>
                Description
                <textarea
                  name="description"
                  defaultValue={draft?.description}
                />
              </label>
              <label>
                Logo URL
                <input name="logo" defaultValue={draft?.logo || ""} />
              </label>
              <label>
                Website
                <input name="website" defaultValue={draft?.website || ""} />
              </label>
              <label>
                <input
                  name="published"
                  type="checkbox"
                  defaultChecked={!!livePage}
                />{" "}
                Publish page and affiliations
              </label>
              <p>
                Groups with two or more published locations get a public page
                automatically. Saving this form sets an explicit publication
                preference. Each organization gets one search result even when its
                page is hidden. Visitors can expand that result to see matching locations.
              </p>
              <button name="op" value="directory">
                Save page
              </button>
              {livePage && (
                <Link href={"/organizations/" + livePage.slug}>
                  View directory
                </Link>
              )}
            </form>
          </details>
          <details>
            <summary>Recent decisions</summary>
            {history.map((a) => (
              <p key={a.id}>
                {a.createdAt.toISOString()} · {a.action} · {a.actorUserId} ·{" "}
                {JSON.stringify(a.metadata)}
                {a.action === "organization_move" &&
                  (() => {
                    const m = a.metadata as {
                      profiles: string[];
                      sources: string[];
                    };
                    return [...new Set(m.sources)].map((source) => {
                      const args = new URLSearchParams({ org: source });
                      m.profiles.forEach((pid, i) => {
                        if (m.sources[i] === source)
                          args.append("profile", pid);
                      });
                      return (
                        <Link
                          className="block"
                          key={source}
                          href={root + "?" + args}
                        >
                          Review reversal to {source}
                        </Link>
                      );
                    });
                  })()}
              </p>
            ))}
          </details>
        </>
      )}
    </main>
  );
}
