import { directoryIndex } from "@/lib/directory-index";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { dashboardAppUrl, publicAppUrl } from "@/lib/app-urls";
import {
  ListingCard,
  listingSelect,
  listingViewer,
} from "@/components/public/listing-card";
import { isVirtualOnly } from "@/lib/virtual-care";
import { ConnectedResultsMap } from "@/components/public/connected-results-map";
import { organizationPins } from "@/lib/organization-pins";
import { BackLink } from "@/components/public/back-link";
import { PublicSearchHeader } from "@/components/public/public-search-header";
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
        select: listingSelect,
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
  // A graphic may also be a flyer. Only use listing artwork identified as a logo.
  const logo =
    d.logo ||
    (
      await prisma.profileImage.findFirst({
        where: {
          profile: { orgId: d.orgId, status: "published" },
          presentationMode: "graphic",
          OR: [
            { altText: { contains: "logo", mode: "insensitive" } },
            { storagePath: { contains: "logo", mode: "insensitive" } },
          ],
        },
        orderBy: [{ isCover: "desc" }, { createdAt: "desc" }],
        select: { url: true },
      })
    )?.url;
  const base = "/organizations/" + d.slug;
  const filtered = !!(q || state || service);
  const session = await getClerkSessionUserId();
  const viewer = await listingViewer(session);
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

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(280px,1fr)_minmax(0,2fr)] lg:gap-10">
            <Card className="ac-profile-hero min-w-0">
              {logo && (
                <Image
                  unoptimized
                  width={240}
                  height={88}
                  src={logo}
                  className="mb-5 h-auto max-h-24 max-w-full object-contain object-left"
                  alt=""
                />
              )}

              <p className="hidden break-words text-xl font-semibold lg:block">
                {d.displayName}
              </p>
              <h1 className="ac-page-heading break-words lg:hidden">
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
              <div className="mt-5 border-t pt-4">
                <a
                  className="ac-inline-link text-sm"
                  href={dashboardAppUrl("/organization-access?slug=" + d.slug)}
                >
                  {o._count.users
                    ? "Request access"
                    : "Claim this organization"}
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
              </div>
            </Card>
            <div className="min-w-0">
              <h1 className="ac-page-heading hidden break-words lg:block">
                {d.displayName}
              </h1>
              {d.description && (
                <p className="mt-4 whitespace-pre-line break-words leading-7 text-muted-foreground">
                  {d.description}
                </p>
              )}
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
              {!filtered &&
                (focus.length > 0 ||
                  insurance.length > 0 ||
                  options.length > levels.length) && (
                  <section className="mt-6 border-t pt-5">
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
                  </section>
                )}
              <section className="mt-6 border-t pt-5">
                <h2 className="text-xl font-semibold">Find a location</h2>
                <form
                  action={base + "#locations"}
                  className="mt-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                >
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
                      className="col-span-full text-left text-sm underline"
                    >
                      Clear filters
                    </Link>
                  )}
                </form>
              </section>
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
                  ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
                  : ""
              }
            >
              <div className="min-w-0 lg:col-start-1 lg:row-start-1">
                {rows.length === 0 && <p>No locations match these filters.</p>}
                {[...groups].map(([region, locations]) => (
                  <section key={region} className="mt-6 first:mt-0">
                    <h3 className="mb-3 text-lg font-semibold">
                      {region} ({locations.length})
                    </h3>
                    <div className="grid gap-4">
                      {locations.map((p) => (
                        <ListingCard
                          key={p.id}
                          profile={p}
                          viewer={viewer}
                          number={numbers.get(p.slug)!}
                          organizationPage
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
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
