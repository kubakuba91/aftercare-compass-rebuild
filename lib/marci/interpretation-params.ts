import { marciSearchParams, MARCI_PARSER_VERSION } from "./search";
import type { SearchInterpretation } from "./interpret";

export function interpretationParams(result: SearchInterpretation, input: string, existing: URLSearchParams) {
  if (result.mode === "unavailable") {
    const params = new URLSearchParams(existing);
    for (const key of ["page", "selected", "cursor", "searchLocation", "searchKeywords", "confirmCity", "confirmationNotice"]) params.delete(key);
    params.set("q", input); params.set("parsedQ", input); params.set("parseVersion", MARCI_PARSER_VERSION);
    params.set("marciMode", "unavailable"); params.set("marciNotice", "unavailable");
    return params;
  }
  const params = marciSearchParams(result.criteria, existing);
  params.delete("confirmCity"); params.delete("confirmationNotice");
  params.set("marciMode", result.mode);
  if (result.criteria.needsClarification) params.set("marciNotice", "clarify");
  if (result.stateRequired) {
    params.set("confirmCity", result.criteria.location);
    if (result.criteria.needsClarification) params.set("confirmationNotice", "clarify");
    params.set("marciNotice", "state");
  }
  return params;
}
