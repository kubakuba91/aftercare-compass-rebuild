import Link from "next/link";
import { publicDirectory, type Provider } from "@/lib/public-organizations";
export { affiliationSelect } from "@/lib/directory-index";

export function OrganizationLink({ org }: { org: Provider }) {
  const d = publicDirectory(org);
  if (!d || org._count.profiles < 2) return null;
  return (
    <p className="my-1 text-sm text-slate-600">
      Part of{" "}
      <Link
        className="relative z-[2] font-semibold underline underline-offset-2"
        href={"/organizations/" + d.slug}
      >
        {d.displayName} ({org._count.profiles})
      </Link>
    </p>
  );
}
