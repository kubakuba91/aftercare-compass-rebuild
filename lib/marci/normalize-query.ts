import { interpretationParams } from "./interpretation-params";
import { interpretMarciSearch } from "./interpret";
import { MARCI_PARSER_VERSION } from "./search";
import { queryValue, type SearchQuery } from "./aftercare-client";
import { prepareSearchSubmission } from "../search-summary";

/** GET submissions (filters/type changes/shared URLs) must interpret new prose too. */
export async function normalizeConnectedSearchQuery(query: SearchQuery, interpret = interpretMarciSearch): Promise<string | null> {
  if (query.searchSummary !== undefined && query.criteriaQuery !== undefined) {
    const submitted = new URLSearchParams();
    for (const [key, raw] of Object.entries(query)) for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) submitted.append(key, value);
    // Preserve an explicitly empty canonical query as well.
    submitted.set("criteriaQuery", queryValue(query, "criteriaQuery"));
    submitted.set("searchSummary", queryValue(query, "searchSummary"));
    const prepared = prepareSearchSubmission(submitted);
    if (prepared.unchanged) return `/search?${submitted}`;
    const clean: SearchQuery = {};
    for (const key of new Set(submitted.keys())) clean[key] = submitted.getAll(key);
    const normalized = await normalizeConnectedSearchQuery(clean, interpret);
    return normalized || `/search?${submitted}`;
  }
  if (queryValue(query, "manual") === "1") return null;
  if (queryValue(query, "insuranceAny") === "yes" && (Array.isArray(query.insurance) ? query.insurance.length : Boolean(query.insurance))) {
    const clean = new URLSearchParams();
    for (const [key, raw] of Object.entries(query)) if (key !== "insuranceAny") for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) clean.append(key, value);
    return `/search?${clean}`;
  }
  const text = queryValue(query, "q").trim();
  if (!text || (queryValue(query, "parsedQ") === text && queryValue(query, "parseVersion") === MARCI_PARSER_VERSION)) return null;
  const existing = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) {
    for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) existing.append(key, value);
  }
  // Match the main search endpoint's input limit without dropping the request.
  if (text.length > 500) {
    existing.set("marciNotice", "clarify");
    existing.set("parsedQ", text);
    existing.set("parseVersion", MARCI_PARSER_VERSION);
    existing.delete("cursor");
    return `/search?${existing}`;
  }
  const result = await interpret(text, queryValue(query, "type") || "sober_living");
  return `/search?${interpretationParams(result, text, existing)}`;
}
