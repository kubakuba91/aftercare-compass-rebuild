import { createHash } from "node:crypto";
import { slugify } from "./slug";

type Directory = {
  slug: string;
  displayName: string;
  description: string;
  logo: string | null;
  website: string | null;
  published: boolean;
};
export type Provider = {
  id: string;
  name: string;
  type: string;
  directory: Directory | null;
  _count: { profiles: number };
};
export function automaticSlug(org: Pick<Provider, "name" | "id">) {
  // Reserve a stable suffix for providers with identical names.
  return (
    (slugify(org.name).slice(0, 62).replace(/-+$/, "") || "provider") +
    "-" +
    createHash("sha256").update(org.id).digest("hex").slice(0, 16)
  );
}
export function publicDirectory(org: Provider) {
  const count = org._count.profiles;
  if (
    !count ||
    org.type === "referent" ||
    org.id.startsWith("system-unclaimed-")
  )
    return null;
  if (org.directory) return org.directory.published ? org.directory : null;
  if (count < 2 || !org.name.trim()) return null;
  return {
    slug: automaticSlug(org),
    displayName: org.name,
    description: "",
    logo: null,
    website: null,
    published: true,
  };
}

export function groupResults<T extends { organization: Provider }>(
  ranked: readonly T[],
) {
  const results: { first: T; members: T[]; directory: Directory | null }[] = [];
  const groups = new Map<string, (typeof results)[number]>();
  for (const item of ranked) {
    const org = item.organization;
    const prior = groups.get(org.id);
    if (prior) {
      // Only switch to an organization card once a second location matches.
      if (prior.members.length === 1) prior.directory = publicDirectory(org);
      prior.members.push(item);
      continue;
    }
    const grouped =
      org._count.profiles > 1 &&
      org.type !== "referent" &&
      !org.id.startsWith("system-unclaimed-");
    const result = { first: item, members: [item], directory: null };
    results.push(result);
    if (grouped) groups.set(org.id, result);
  }
  return results;
}

export function matchingPlaces(
  locations: readonly { publicCity: string; publicState: string }[],
) {
  if (!locations.length) return "Virtual care";
  const cities = [
    ...new Set(
      locations
        .map((p) =>
          [p.publicCity.trim(), p.publicState.trim()]
            .filter(Boolean)
            .join(", "),
        )
        .filter(Boolean),
    ),
  ].sort();
  if (cities.length <= 3) return cities.join(" · ") || "Location not listed";
  return (
    [...new Set(locations.map((p) => p.publicState.trim()).filter(Boolean))]
      .sort()
      .join(" · ") || "Multiple locations"
  );
}
