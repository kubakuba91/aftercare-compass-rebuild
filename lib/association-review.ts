import { createHash } from "node:crypto";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const version = (rows: { id: string; updatedAt: Date }[]) =>
  digest(
    rows
      .map((r) => r.id + ":" + r.updatedAt.toISOString())
      .sort()
      .join("|"),
  );
export type Candidate = {
  id: string;
  orgId: string;
  programName: string;
  organization: { name: string };
  websiteUrl: string | null;
  admissionsContactEmail: string | null;
  admissionsContactPhone: string | null;
  updatedAt: Date;
};
function signals(p: Candidate) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  let domain = "";
  try {
    domain = new URL(
      (p.websiteUrl || "").replace(/^(?!https?:\/\/)/i, "https://"),
    ).hostname.replace(/^www\./, "");
  } catch {}
  const phone = p.admissionsContactPhone?.replace(/\D/g, "").slice(-10) || "";
  const email = p.admissionsContactEmail?.trim().toLowerCase() || "";
  return {
    domain: /^(facebook|instagram|google|example)\.com$/.test(domain)
      ? ""
      : domain,
    phone: phone.length === 10 && !/^(.)\1+$/.test(phone) ? phone : "",
    email: email.includes("@") && !email.endsWith("@example.com") ? email : "",
    brand: norm(p.programName.split(/\s+[-–—]\s+/)[0]),
    organization: p.orgId.startsWith("system-unclaimed-")
      ? ""
      : norm(p.organization.name),
  };
}
// Index combinations, avoiding a directory-wide pairwise join.
export function suggestions<T extends Candidate>(profiles: T[]) {
  const buckets = new Map<string, T[]>();
  for (const p of profiles) {
    const fields = Object.entries(signals(p)).filter(([, v]) => v.length >= 5);
    for (const [i, a] of fields.entries())
      for (const b of fields.slice(i + 1)) {
        const key = JSON.stringify([a, b]);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(p);
      }
  }
  const groups = new Map<string, { profiles: T[]; evidence: Set<string> }>();
  for (const [key, rows] of buckets) {
    // Shared inventory accounts do not represent a provider.
    if (
      rows.length < 2 ||
      rows.every(
        (r) =>
          r.orgId === rows[0].orgId && !r.orgId.startsWith("system-unclaimed-"),
      )
    )
      continue;
    const ids = rows
      .map((p) => p.id)
      .sort()
      .join("|");
    const group = groups.get(ids) ?? {
      profiles: rows,
      evidence: new Set<string>(),
    };
    for (const [field] of JSON.parse(key)) group.evidence.add(field);
    groups.set(ids, group);
  }
  return [...groups.values()]
    .map(({ profiles, evidence }) => ({
      profiles,
      evidence: [...evidence],
      fingerprint: digest(
        JSON.stringify(
          profiles
            .map((p) => JSON.stringify([p.id, p.orgId, signals(p)]))
            .sort(),
        ) + JSON.stringify([...evidence].sort()),
      ),
    }))
    .sort((a, b) => b.profiles.length - a.profiles.length);
}
export function blocked(p: {
  ownershipStatus: string;
  telehealthMode: string | null;
  _count: Record<string, number>;
  organization: {
    _count: { users: number; invites: number; accessRequests: number };
    stripeSubscriptionId: string | null;
  };
}) {
  if (p.ownershipStatus !== "unclaimed") return "Ownership review";
  if (p.telehealthMode === "Virtual only") return "Virtual plan review";
  if (
    p.organization.stripeSubscriptionId ||
    p.organization._count.users ||
    p.organization._count.invites ||
    p.organization._count.accessRequests
  )
    return "Source team, subscription or invitation";
  return Object.entries(p._count).find(([, n]) => n)?.[0] || "";
}
