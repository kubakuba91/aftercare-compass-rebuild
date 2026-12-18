import type { Metadata } from "next";
import { publicSeoUrl } from "./profile-seo";
import { searchPage, searchPageHref, type SearchQuery } from "./search-pagination";
const values = (v: string | string[] | undefined) => v === undefined ? [] : Array.isArray(v) ? v : [v];
export function searchMetadata(query: SearchQuery): Metadata {
  const page = searchPage(query.page);
  const params: SearchQuery = { ...query };
  if (values(params.type)[0] !== "continued_care") delete params.type;
  if (values(params.sort)[0] === "recommended") delete params.sort;
  const filtered = Object.entries(params).some(([key,value]) => !["page","type","filters","selected"].includes(key) && values(value).some(Boolean));
  const label = values(params.type)[0] === "continued_care" ? "Continued care programs" : "Sober living homes";
  return {
    title: { absolute: `${label}${page > 1 ? ` — Page ${page}` : ""} | Aftercare Compass` },
    description: `Browse public ${label.toLowerCase()} and program-reported availability on Aftercare Compass. Confirm eligibility and openings directly with each program.`,
    alternates: { canonical: publicSeoUrl(searchPageHref(params, page)) },
    robots: { index: !filtered, follow: true }
  };
}
