import Image from "next/image";
import Link from "next/link";
import { MapPin, ArrowRight } from "lucide-react";
import { approximatePublicPoint, milesBetween } from "@/lib/public-location";
import { isVirtualOnly } from "@/lib/virtual-care";
import type { Provider } from "@/lib/public-organizations";

type Match = {
  id: string;
  publicCity: string;
  publicState: string;
  type: string;
  telehealthMode: string | null;
  latitude: unknown;
  longitude: unknown;
  publicLatitude: unknown;
  publicLongitude: unknown;
};
const coordinate = (n: unknown) => (n == null ? null : Number(n));
export function OrganizationResult({
  directory,
  number,
  count,
  matches,
  selected,
  center,
  image,
}: {
  directory: NonNullable<Provider["directory"]>;
  number: number;
  count: number;
  matches: Match[];
  selected: boolean;
  center: { lat: number; lng: number } | null;
  image: string;
}) {
  const locations = matches.filter((p) => !isVirtualOnly(p));
  const states = [
    ...new Set(locations.map((p) => p.publicState).filter(Boolean)),
  ].sort();
  const nearby = center
    ? locations
        .flatMap((p) => {
          const point = approximatePublicPoint({
            ...p,
            latitude: coordinate(p.latitude),
            longitude: coordinate(p.longitude),
            publicLatitude: coordinate(p.publicLatitude),
            publicLongitude: coordinate(p.publicLongitude),
          });
          return point ? [{ p, distance: milesBetween(center, point) }] : [];
        })
        .sort((a, b) => a.distance - b.distance)[0]
    : null;
  const place = nearby?.p ?? locations[0];
  return (
    <Link
      href={"/organizations/" + directory.slug}
      id={"listing-" + matches[0].id}
      className={
        "group block overflow-hidden rounded-2xl border bg-white shadow-sm transition hover:shadow-md focus-ring " +
        (selected ? "ring-2 ring-primary" : "")
      }
    >
      <article className="search-result-layout">
        <div className="search-result-photo relative min-h-40 bg-slate-50">
          <Image
            fill
            unoptimized
            alt=""
            src={directory.logo || image}
            className={directory.logo ? "object-contain p-5" : "object-cover"}
          />
          <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2 py-1 text-xs font-semibold">
            {number}
          </span>
        </div>
        <div className="flex min-w-0 flex-col items-start gap-2 p-5">
          <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
            {count} locations
          </span>
          <h2 className="search-result-title group-hover:underline">
            {directory.displayName}
          </h2>
          <p className="flex items-center gap-1 text-sm text-slate-600">
            <MapPin size={15} aria-hidden="true" />
            {nearby
              ? `Nearest match · ${nearby.p.publicCity}, ${nearby.p.publicState} · ~${nearby.distance.toFixed(1)} mi`
              : !place
                ? "Virtual care"
                : locations.length === 1
                  ? [place.publicCity, place.publicState]
                      .filter(Boolean)
                      .join(", ")
                  : states.join(" · ")}
          </p>
          {matches.length < count && (
            <p className="text-sm">
              {matches.length} of {count} locations match your search
            </p>
          )}
          {directory.description && (
            <p className="line-clamp-2 text-sm text-slate-600">
              {directory.description}
            </p>
          )}
          <span className="mt-auto inline-flex items-center gap-2 pt-2 font-semibold text-primary">
            View all {count} locations{" "}
            <ArrowRight size={16} aria-hidden="true" />
          </span>
        </div>
      </article>
    </Link>
  );
}

// When staff hide a directory, expose only matching public profile fields.
export function LocationMatches({
  matches,
  number,
}: {
  matches: (Pick<
    Match,
    "id" | "publicCity" | "publicState" | "type" | "telehealthMode"
  > & { slug: string; programName: string })[];
  number: number;
}) {
  return (
    <details
      id={"listing-" + matches[0].id}
      className="rounded-2xl border bg-white p-5 shadow-sm"
    >
      <summary className="cursor-pointer font-semibold text-primary">
        {number}. {matches[0].programName} · View {matches.length} matching
        locations
      </summary>
      <ul className="mt-3 max-h-72 divide-y overflow-auto">
        {matches.map((p) => (
          <li key={p.id}>
            <Link
              href={"/profiles/" + p.slug}
              className="block py-3 text-sm hover:underline"
            >
              {p.programName} ·{" "}
              {isVirtualOnly(p)
                ? "Virtual care"
                : [p.publicCity, p.publicState].filter(Boolean).join(", ")}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
