type Query = Record<string, string | string[] | undefined>;
const interpretedFilters = ["population", "mat", "matAny", "insurance", "insuranceAny", "amenity", "levelOfCare", "availability", "maxPrice"];

/** Rebuild editable wording from applied criteria, including after chip removal. */
export function searchSummary(query: Query) {
  const values = (key: string) => Array.isArray(query[key]) ? query[key] as string[] : query[key] ? [query[key] as string] : [];
  const first = (key: string) => values(key)[0] || "";
  const q = first("q");
  if (first("marciNotice")) return q;
  if (!q && !interpretedFilters.some(key => values(key).length)) return "";
  const clinical = first("type") === "continued_care";
  const parts = [q, clinical ? "continued care" : "sober living", ...values("population")];
  parts.push(...values("amenity"), ...values("levelOfCare"));
  if (first("matAny")) parts.push(clinical ? "offering MAT" : "MAT accepted");
  parts.push(...values("mat").map(value => `${clinical ? "offering" : "accepting"} ${value}`));
  if (first("insuranceAny")) parts.push("insurance accepted");
  parts.push(...values("insurance").map(value => `payment: ${value}`));
  if (first("maxPrice")) parts.push(`under $${first("maxPrice")} per week`);
  if (first("availability") === "available") parts.push(clinical ? "accepting new patients" : "available beds");
  return parts.filter(Boolean).join(", ");
}

/** Convert the editable summary back into criteria, or replace its old AI filters. */
export function prepareSearchSubmission(params: URLSearchParams) {
  if (!params.has("searchSummary") || !params.has("criteriaQuery")) return { unified: false, unchanged: false };
  const unchanged = (params.get("q") || "").trim() === params.get("searchSummary");
  const criteriaQuery = params.get("criteriaQuery") || "";
  params.delete("searchSummary"); params.delete("criteriaQuery");
  for (const key of ["page", "selected", "cursor"]) params.delete(key);
  if (unchanged) {
    params.set("q", criteriaQuery);
    params.set("parsedQ", criteriaQuery);
  } else {
    for (const key of [...interpretedFilters, "parsedQ", "parseVersion", "searchLocation", "searchKeywords", "marciNotice", "marciMode"]) params.delete(key);
  }
  return { unified: true, unchanged };
}
