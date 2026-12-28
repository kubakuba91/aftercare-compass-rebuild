import { MARCI_PARSER_VERSION, emptySearch } from "./search";
import { parseSearchLocation } from "../search-location";
import { NextRequest, NextResponse } from "next/server";
import { interpretMarciSearch } from "./interpret";
import { interpretationParams } from "./interpretation-params";
import { prepareSearchSubmission } from "../search-summary";

export function createSearchPostHandler(interpret = interpretMarciSearch) {
  return async function POST(request: NextRequest) {
    if (process.env.NODE_ENV === "production" && process.env.MARCI_SEARCH_ENABLED !== "true") return new NextResponse(null, { status: 404 });
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== request.headers.get("host")) return new NextResponse(null, { status: 403 });
    if (Number(request.headers.get("content-length") || 0) > 12000) return new NextResponse(null, { status: 413 });
    const form = await request.formData();
    const input = String(form.get("q") || "").trim();
    const existing = new URLSearchParams();
    for (const key of ["type", "population", "specialty", "minPrice", "maxPrice", "radius", "duration", "amenity", "mat", "matAny", "levelOfCare", "clinicalFocus", "insurance", "insuranceAny", "verified", "availability", "delivery", "virtualState", "sort", "filters", "parsedQ", "parseVersion", "searchLocation", "searchKeywords", "searchSummary", "criteriaQuery", "marciNotice", "marciMode", "marci"]) {
      for (const value of form.getAll(key)) if (typeof value === "string") existing.append(key, value);
    }
    existing.set("q", input);
    const prepared = prepareSearchSubmission(existing);
    if (prepared.unchanged) {
      const response = NextResponse.redirect(new URL(`/search?${existing}`, request.url), 303);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (input.length > 500) return new NextResponse("Search must be 500 characters or fewer.", { status: 400 });
    const currentType: "continued_care" | "sober_living" = existing.get("type") === "continued_care" ? "continued_care" : "sober_living";
    // Only an unchanged, previously interpreted location can skip the model.
    // A sentence ending in a state is not necessarily a plain location.
    const unchangedLocation = existing.get("parsedQ") === input && existing.get("parseVersion") === MARCI_PARSER_VERSION && Boolean(parseSearchLocation(input));
    const result = !input || unchangedLocation
      ? { mode: "structured" as const, criteria: { ...emptySearch(), location: input, type: currentType } }
      : await interpret(input, currentType);
    const params = interpretationParams(result, input, existing);
    const response = NextResponse.redirect(new URL(`/search?${params}`, request.url), 303);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

}
