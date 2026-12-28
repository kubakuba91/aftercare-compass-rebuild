import { interpretationParams } from "./interpretation-params";
import { interpretMarciSearch } from "./interpret";
import { MARCI_PARSER_VERSION } from "./search";
import { parseSearchLocation } from "../search-location";
import { queryValue, type SearchQuery } from "./aftercare-client";

/** GET submissions (filters/type changes/shared URLs) must interpret new prose too. */
export async function normalizeConnectedSearchQuery(query: SearchQuery, interpret = interpretMarciSearch) {
  if (queryValue(query, "insuranceAny") === "yes" && (Array.isArray(query.insurance) ? query.insurance.length : Boolean(query.insurance))) {
    const clean = new URLSearchParams();
    for (const [key, raw] of Object.entries(query)) if (key !== "insuranceAny") for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) clean.append(key, value);
    return `/search?${clean}`;
  }
  const text = queryValue(query, "q").trim();
  if (!text || (queryValue(query, "parsedQ") === text && queryValue(query, "parseVersion") === MARCI_PARSER_VERSION) || parseSearchLocation(text)) return null;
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
