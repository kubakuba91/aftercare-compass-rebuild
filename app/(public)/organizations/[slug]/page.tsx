import { directoryIndex } from "@/lib/directory-index";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { dashboardAppUrl, publicAppUrl } from "@/lib/app-urls";
import { canUseLiveAvailability } from "@/lib/feature-gates";
import { isVirtualOnly } from "@/lib/virtual-care";
import { ConnectedResultsMap } from "@/components/public/connected-results-map";
import { organizationPins } from "@/lib/organization-pins";
import { BackLink } from "@/components/public/back-link";
import { PublicSearchHeader } from "@/components/public/public-search-header";
import { ProfileGallery } from "@/components/public/profile-gallery";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { getClerkSessionUserId } from "@/lib/current-user";
import { parseSearchLocation } from "@/lib/search-location";
import {
  MapPin,
  ExternalLink,
  ArrowRight,
  House,
  Search,
  ChevronRight,
} from "lucide-react";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ state?: string; q?: string; service?: string }>;
};
const load = cache(async (slug: string) => {
  const d = (await directoryIndex()).find((page) => page.slug === slug);
  if (!d) notFound();
  const organization = await prisma.organization.findUnique({
    where: { id: d.orgId },
    select: {
      type: true,
      subscriptionPlan: true,
      subscriptionStatus: true,
      trialEndsAt: true,
      _count: {
        select: {
          users: { where: { isActive: true, role: "aftercare_admin" } },
        },
      },
      profiles: {
        where: { status: "published" },
        orderBy: [
          { publicState: "asc" },
          { publicCity: "asc" },
          { programName: "asc" },
        ],
        select: {
          id: true,
          slug: true,
          programName: true,
          type: true,
          telehealthMode: true,
          statesServed: true,
          publicCity: true,
          publicState: true,
          publicLatitude: true,
          publicLongitude: true,
          ownershipStatus: true,
          bedsAvailable: true,
          acceptingNewPatients: true,
          clinicalFocus: true,
          recoveryResidenceLevel: true,
          recoverySupportServices: true,
          insuranceAccepted: true,
          levelsOfCare: true,
          supportServices: true,
          images: {
            orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }],
            take: 1,
          },
        },
      },
    },
  });
  if (!organization?.profiles.length) notFound();
  return { ...d, organization };
});
export async function generateMetadata({ params }: Props) {
  const d = await load((await params).slug);
  return {
    title: d.displayName,
    description: d.description,
    alternates: { canonical: publicAppUrl("/organizations/" + d.slug) },
  };
}
export default async function Directory({ params, searchParams }: Props) {
  const d = await load((await params).slug),
    o = d.organization,
    all = o.profiles;
  const { state, q, service } = await searchParams;
  const states = (p: (typeof all)[number]) =>
    isVirtualOnly(p) ? p.statesServed : [p.publicState];
  const services = (p: (typeof all)[number]) => [
    ...(p.recoveryResidenceLevel ? [p.recoveryResidenceLevel] : []),
    ...p.recoverySupportServices,
    ...p.levelsOfCare,
    ...p.supportServices,
  ];
  const rows = all.filter(
    (p) =>
      (!state || states(p).includes(state)) &&
      (!service || services(p).includes(service)) &&
      [p.programName, p.publicCity]
        .join(" ")
        .toLowerCase()
        .includes(String(q || "").toLowerCase()),
  );
  const available = (p: (typeof all)[number]) =>
    canUseLiveAvailability(o, p) &&
    Boolean(
      p.type === "sober_living" ? p.bedsAvailable : p.acceptingNewPatients,
    );
  const unique = (values: string[]) =>
    [...new Set(values.filter(Boolean))].sort();
  const regions = unique(all.flatMap(states));
  const regionName = (value: string) =>
    parseSearchLocation(value)?.state.coverage || value;
  const options = unique(all.flatMap(services));
  const levels = unique(
    all.flatMap((p) =>
      p.recoveryResidenceLevel ? [p.recoveryResidenceLevel] : p.levelsOfCare,
    ),
  );
  const focus = unique(all.flatMap((p) => p.clinicalFocus));
  const insurance = unique(all.flatMap((p) => p.insuranceAccepted));
  const photos = [
    ...new Map(
      all.flatMap((p) => p.images).map((image) => [image.url, image]),
    ).values(),
  ].slice(0, 3);
  const base = "/organizations/" + d.slug;
  const filtered = !!(q || state || service);
  const session = await getClerkSessionUserId();
  const groups = new Map<string, typeof rows>();
  for (const p of rows) {
    const key = isVirtualOnly(p)
      ? "Virtual care"
      : regionName(p.publicState) || "Other locations";
    const group = groups.get(key) || [];
    group.push(p);
    groups.set(key, group);
  }
  const pins = organizationPins([...groups.values()].flat());
  const numbers = new Map(pins.map((p) => [p.slug, p.number]));
  const showMap = pins.some((p) => p.mapLocation);
  return (
    <>
      <PublicSearchHeader defaultType={all[0].type} isSignedIn={!!session} />
      <main className="ac-public-page-background">
        <div className="shell ac-profile-page py-8">
          <div className="mb-5">
            <BackLink href={"/search?type=" + all[0].type}>
              Back to search
            </BackLink>
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-x-6">
            <Card className="ac-profile-hero min-w-0">
              <div className="ac-profile-heading">
                <div className="min-w-0">
                  {d.logo && (
                    <Image
                      unoptimized
                      width={180}
                      height={56}
                      src={d.logo}
                      className="mb-4 h-14 max-w-full object-contain object-left"
                      alt=""
                    />
                  )}
                  <h1 className="ac-page-heading break-words">
                    {d.displayName}
                  </h1>
                  <div className="ac-profile-location">
                    <span>
                      <MapPin size={17} aria-hidden="true" />
                      {all.length} {all.length === 1 ? "location" : "locations"}
                      {regions.length ? " · " + regions.join(", ") : ""}
                    </span>
                    {d.website && (
                      <a
                        className="ac-inline-link"
                        href={d.website}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        Visit website
                        <ExternalLink size={15} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
              <div className="ac-tag-row mt-4">
                {unique(
                  all.map((p) =>
                    p.type === "sober_living"
                      ? "Sober living"
                      : "Continued care",
                  ),
                ).map((t) => (
                  <Tag key={t}>
                    <House size={15} aria-hidden="true" />
                    {t}
                  </Tag>
                ))}
                {levels.slice(0, 4).map((t) => (
                  <Tag key={t} className="max-w-full !whitespace-normal">
                    {t}
                  </Tag>
                ))}
              </div>
              <ProfileGallery
                profile={{
                  slug: d.slug,
                  programName: d.displayName,
                  type: all[0].type,
                  images: photos,
                }}
                organization
              />
              {d.description && (
                <div className="mt-6">
                  <h2 className="text-xl font-semibold">
                    About {d.displayName}
                  </h2>
                  <p className="mt-2 whitespace-pre-line break-words leading-7">
                    {d.description}
                  </p>
                </div>
              )}
            </Card>
            <aside className="min-w-0 space-y-4 lg:sticky lg:top-5 lg:col-start-2 lg:row-start-1 lg:row-span-2">
              <Card>
                <h2 className="text-xl font-semibold">Find a location</h2>
                <form action={base + "#locations"} className="mt-4 grid gap-3">
                  <label className="grid min-w-0 gap-1 text-sm font-medium">
                    City or program
                    <input
                      className="min-w-0 rounded-xl border px-3 py-2.5 font-normal"
                      type="search"
                      name="q"
                      placeholder="Search by city or name"
                      defaultValue={q}
                    />
                  </label>
                  {(
                    [
                      ["state", "State", state, regions],
                      ["service", "Service", service, options],
                    ] as const
                  ).map(
                    ([key, label, value, choices]) =>
                      choices.length > 0 && (
                        <label
                          key={key}
                          className="grid min-w-0 gap-1 text-sm font-medium"
                        >
                          {label}
                          <select
                            name={key}
                            defaultValue={value}
                            className="w-full min-w-0 rounded-xl border bg-white px-3 py-2.5 font-normal"
                          >
                            <option value="">All {key}s</option>
                            {choices.map((x) => (
                              <option key={x} value={x}>
                                {key === "state" ? regionName(x) : x}
                              </option>
                            ))}
                          </select>
                        </label>
                      ),
                  )}
                  <button className="ac-button ac-button--primary mt-1">
                    <Search size={17} aria-hidden="true" />
                    Find locations
                  </button>
                  {filtered && (
                    <Link
                      href={base + "#locations"}
                      className="text-center text-sm underline"
                    >
                      Clear filters
                    </Link>
                  )}
                </form>
                {regions.length > 1 && regions.length <= 8 && (
                  <div className="mt-5 border-t pt-3">
                    {regions.map((region) => (
                      <Link
                        key={region}
                        href={
                          base +
                          "?state=" +
                          encodeURIComponent(region) +
                          "#locations"
                        }
                        className="flex items-center justify-between gap-3 py-2 text-sm font-medium hover:underline"
                      >
                        {regionName(region)}
                        <span className="flex items-center gap-2 text-muted-foreground">
                          {all.filter((p) => states(p).includes(region)).length}
                          <ChevronRight size={15} aria-hidden="true" />
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </Card>
              <a
                className="ac-inline-link text-sm"
                href={dashboardAppUrl("/organization-access?slug=" + d.slug)}
              >
                {o._count.users ? "Request access" : "Claim this organization"}
                <ArrowRight size={15} aria-hidden="true" />
              </a>
            </aside>
            <div className="min-w-0 space-y-5 lg:col-start-1">
              {!filtered &&
                (focus.length > 0 ||
                  insurance.length > 0 ||
                  options.length > levels.length) && (
                  <Card>
                    <h2 className="text-xl font-semibold">Care and coverage</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Services and insurance vary by location.
                    </p>
                    {(
                      [
                        ["Clinical focus", focus],
                        [
                          "Services",
                          options.filter((x) => !levels.includes(x)),
                        ],
                        ["Insurance", insurance],
                      ] as const
                    ).map(
                      ([title, items]) =>
                        items.length > 0 && (
                          <div key={title} className="mt-4">
                            <h3 className="mb-2 text-sm font-semibold">
                              {title}
                            </h3>
                            <div className="ac-tag-row">
                              {items.slice(0, 6).map((x) => (
                                <Tag
                                  key={x}
                                  variant="secondary"
                                  className="max-w-full !whitespace-normal"
                                >
                                  {x}
                                </Tag>
                              ))}
                            </div>
                            {items.length > 6 && (
                              <details className="mt-2 text-sm">
                                <summary className="cursor-pointer font-medium text-primary">
                                  Show {items.length - 6} more
                                </summary>
                                <p className="mt-2">
                                  {items.slice(6).join(" · ")}
                                </p>
                              </details>
                            )}
                          </div>
                        ),
                    )}
                  </Card>
                )}
            </div>
          </div>
          <section id="locations" className="mt-6 scroll-mt-24">
            <div className="mb-4 flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold">
                Locations ({rows.length})
              </h2>
              {filtered && (
                <Link
                  className="ac-inline-link mt-2 text-sm"
                  href={base + "#locations"}
                >
                  View all {all.length} locations
                </Link>
              )}
            </div>
            <div
              className={
                showMap
                  ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
                  : ""
              }
            >
              <Card className="min-w-0 lg:col-start-1 lg:row-start-1">
                {rows.length === 0 && <p>No locations match these filters.</p>}
                {[...groups].map(([region, locations]) => (
                  <section key={region} className="mt-6 first:mt-0">
                    <h3 className="rounded-lg bg-slate-50 px-3 py-2 text-sm font-semibold">
                      {region} ({locations.length})
                    </h3>
                    <div className="divide-y">
                      {locations.map((p) => (
                        <Link
                          key={p.id}
                          id={"listing-" + p.slug}
                          href={"/profiles/" + p.slug}
                          className="group flex scroll-mt-28 items-center gap-3 px-2 py-4 target:bg-teal-50 hover:bg-slate-50"
                        >
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-white">
                            {numbers.get(p.slug)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h4 className="font-semibold text-primary group-hover:underline">
                              {p.programName}
                            </h4>
                            <p className="mt-1 text-sm text-muted-foreground">
                              {isVirtualOnly(p)
                                ? p.statesServed.join(", ")
                                : [p.publicCity, p.publicState]
                                    .filter(Boolean)
                                    .join(", ")}
                            </p>
                            <p className="mt-1 text-sm">
                              {services(p).slice(0, 3).join(" · ")}
                            </p>
                            {available(p) && (
                              <p className="text-sm font-semibold text-teal-800">
                                Availability reported
                              </p>
                            )}
                          </div>
                          <ArrowRight
                            size={18}
                            className="shrink-0 text-primary"
                            aria-hidden="true"
                          />
                        </Link>
                      ))}
                    </div>
                  </section>
                ))}
              </Card>
              {showMap && (
                <ConnectedResultsMap listings={pins} selected="" organization />
              )}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
