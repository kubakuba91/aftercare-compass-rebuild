export const SEARCH_PAGE_SIZE = 50;
export type SearchQuery = Record<string, string | string[] | undefined>;
const values = (v: string | string[] | undefined) => v === undefined ? [] : Array.isArray(v) ? v : [v];
export function searchPage(value: string | string[] | undefined) {
  const raw = values(value)[0] || "1";
  const page = /^\d+$/.test(raw) ? Number(raw) : 1;
  return Number.isSafeInteger(page) && page >= 1 && page <= 10000 ? page : 1;
}
export function searchPageHref(query: SearchQuery, page: number) {
  const params = new URLSearchParams();
  for (const key of Object.keys(query).sort()) {
    if (["page", "selected", "filters"].includes(key)) continue;
    for (const value of values(query[key]).filter(Boolean).sort()) params.append(key, value);
  }
  if (page > 1) params.set("page", String(page));
  return `/search${params.size ? `?${params}` : ""}`;
}
export function searchPagesKey(query: SearchQuery) { return searchPageHref(query, 1); }
export type PageBatch<T> = { page: number; data: T };
export function mergePageBatches<T>(previous: PageBatch<T>[], current: PageBatch<T>): PageBatch<T>[] {
  const last = previous.at(-1);
  if (!last || current.page < last.page || current.page > last.page + 1) return [current];
  if (current.page === last.page) return [...previous.slice(0,-1), current];
  return [...previous, current];
}
