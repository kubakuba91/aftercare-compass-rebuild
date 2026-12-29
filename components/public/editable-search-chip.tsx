import Link from "next/link";
import { searchTagLabel } from "@/lib/search-tag-label";

type Props = { label: string; href: string; filterKey: string; value: string; options?: string[]; query: Record<string, string | string[] | undefined> };

export function EditableSearchChip({ href, filterKey, value, query }: Props) {
  const type = Array.isArray(query.type) ? query.type[0] : query.type;
  const tag = searchTagLabel(filterKey, value, type || "sober_living");
  return (
    <div className="inline-flex items-center rounded-md border border-black/10 bg-white text-sm text-[#17212b]">
      <span className="px-2.5 py-1">{tag}</span>
      {filterKey !== "type" ? (
        <Link className="focus-ring px-2 py-1" href={href} aria-label={`Remove filter: ${tag}`}>
          <span aria-hidden="true">×</span>
        </Link>
      ) : null}
    </div>
  );
}
