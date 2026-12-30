import { stateAliases } from "./us-states";
import { MARCI_PARSER_VERSION } from "./marci/version";

export function confirmedSearchStateHref(query: Record<string, string | string[] | undefined>, city: string, state: string) {
  if (!city.trim() || city.length > 120 || !Object.values(stateAliases).includes(state)) throw new Error("Choose a valid city and state.");
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) params.append(key, value);
  const notice = params.get("confirmationNotice");
  for (const key of ["confirmCity", "confirmationNotice", "marciNotice", "cursor", "page", "selected", "searchSummary", "criteriaQuery"]) params.delete(key);
  const location = `${city.trim()}, ${state}`;
  const keywords = params.get("searchKeywords") || "";
  params.set("q", [location, keywords].filter(Boolean).join(" "));
  if (keywords) params.set("searchLocation", location); else params.delete("searchLocation");
  params.set("parsedQ", params.get("q")!); params.set("parseVersion", MARCI_PARSER_VERSION); params.set("marci", "1");
  if (notice === "clarify") params.set("marciNotice", "clarify");
  return `/search?${params}`;
}
