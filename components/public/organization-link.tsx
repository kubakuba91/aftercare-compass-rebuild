import Link from "next/link";
export const affiliationSelect = {
  directory: { select: { published: true, displayName: true, slug: true } },
  _count: { select: { profiles: { where: { status: "published" } } } },
} as const;
export function OrganizationLink({
  org,
}: {
  org: {
    directory: { published: boolean; displayName: string; slug: string } | null;
    _count: { profiles: number };
  };
}) {
  const d = org.directory;
  if (!d?.published || org._count.profiles < 2) return null;
  return (
    <p className="my-1 text-sm text-slate-600">
      Part of{" "}
      <Link
        className="font-semibold underline underline-offset-2"
        href={"/organizations/" + d.slug}
      >
        {d.displayName} ({org._count.profiles})
      </Link>
    </p>
  );
}
