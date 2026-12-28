import Link from "next/link";

type Props = { label: string; href: string; filterKey: string; value: string; options?: string[]; query: Record<string, string | string[] | undefined> };

export function EditableSearchChip({ label, href, filterKey }: Props) {
  return (
    <div className="inline-flex items-center rounded-md border border-black/10 bg-white text-sm text-[#17212b]">
      <span className="px-2.5 py-1">{label}</span>
      {filterKey !== "type" ? (
        <Link className="focus-ring px-2 py-1" href={href} aria-label={`Remove filter: ${label}`}>
          <span aria-hidden="true">×</span>
        </Link>
      ) : null}
    </div>
  );
}
