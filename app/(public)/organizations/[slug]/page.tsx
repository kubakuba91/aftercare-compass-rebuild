import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { dashboardAppUrl, publicAppUrl } from "@/lib/app-urls";
import { canUseLiveAvailability } from "@/lib/feature-gates";
import { isVirtualOnly } from "@/lib/virtual-care";
import { ApproximateLocationMap } from "@/components/public/approximate-location-map";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ state?: string; q?: string; service?: string }>;
};
const load = cache(async (slug: string) => {
  const d = await prisma.organizationDirectory.findFirst({
    where: {
      slug,
      published: true,
      organization: { profiles: { some: { status: "published" } } },
    },
    include: {
      organization: {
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
              levelsOfCare: true,
              supportServices: true,
              images: {
                orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }],
                take: 1,
                select: { url: true },
              },
            },
          },
        },
      },
    },
  });
  if (!d) notFound();
  return d;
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
  const pins = rows
    .filter(
      (p) =>
        !isVirtualOnly(p) &&
        p.publicLatitude != null &&
        p.publicLongitude != null,
    )
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      programName: p.programName,
      type: p.type,
      publicCity: p.publicCity,
      publicState: p.publicState,
      latitude: null,
      longitude: null,
      publicLatitude: Number(p.publicLatitude),
      publicLongitude: Number(p.publicLongitude),
      isAvailable: available(p),
      selectionHref: "/profiles/" + p.slug,
    }));
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-10 text-slate-800">
      <Link href="/search">← Search all programs</Link>
      <header className="space-y-4 rounded-3xl bg-teal-50 p-7">
        {d.logo && (
          <Image
            unoptimized
            width={192}
            height={64}
            src={d.logo}
            className="h-16 max-w-full object-contain"
            alt=""
          />
        )}
        <h1 className="text-4xl font-bold">{d.displayName}</h1>
        <p>{d.description}</p>
        {d.website && (
          <a className="mr-5 underline" href={d.website}>
            Visit website
          </a>
        )}
        <a
          className="underline"
          href={dashboardAppUrl("/organization-access?slug=" + d.slug)}
        >
          {o._count.users ? "Request access" : "Claim this organization"}
        </a>
      </header>
      <form className="flex flex-wrap gap-3">
        <input
          className="rounded-lg border p-3"
          aria-label="Program or city"
          placeholder="Program or city"
          name="q"
          defaultValue={q}
        />
        {(
          [
            ["state", state, all.flatMap(states)],
            ["service", service, all.flatMap(services)],
          ] as const
        ).map(([key, value, choices]) => (
          <select
            key={key}
            name={key}
            aria-label={key}
            defaultValue={value}
            className="max-w-full rounded-lg border p-3"
          >
            <option value="">All {key}s</option>
            {[...new Set(choices.filter(Boolean))].sort().map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        ))}
        <button className="rounded-full bg-teal-800 px-6 py-3 text-white">
          Filter
        </button>
        <Link className="p-3 underline" href={"/organizations/" + d.slug}>
          Clear
        </Link>
      </form>
      <h2 className="text-xl font-semibold">
        {rows.length} of {all.length} programs
      </h2>
      {!!pins.length && (
        <ApproximateLocationMap listings={pins} mapClassName="h-80" />
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((p) => (
          <Link
            key={p.id}
            href={"/profiles/" + p.slug}
            className="overflow-hidden rounded-2xl border bg-white shadow-sm hover:shadow-lg"
          >
            {p.images[0] && (
              <Image
                unoptimized
                width={640}
                height={320}
                loading="lazy"
                className="h-40 w-full object-cover"
                alt=""
                src={p.images[0].url}
              />
            )}
            <div className="space-y-2 p-5">
              <p>
                {isVirtualOnly(p)
                  ? "Virtual · " + p.statesServed.join(", ")
                  : [p.publicCity, p.publicState].filter(Boolean).join(", ")}
              </p>
              <h3 className="text-xl font-semibold">{p.programName}</h3>
              <p>{services(p).slice(0, 3).join(" · ")}</p>
              {available(p) && (
                <strong className="text-teal-800">Availability reported</strong>
              )}
              <p className="underline">View program →</p>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
