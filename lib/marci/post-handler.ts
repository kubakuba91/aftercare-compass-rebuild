import { emptySearch } from "./search";
import { parseSearchLocation } from "../search-location";
import { NextRequest, NextResponse } from "next/server";
import { interpretMarciSearch } from "./interpret";
import { interpretationParams } from "./interpretation-params";

export function createSearchPostHandler(interpret = interpretMarciSearch) {
  return async function POST(request: NextRequest) {
    if (process.env.NODE_ENV === "production" && process.env.MARCI_SEARCH_ENABLED !== "true") return new NextResponse(null, { status: 404 });
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== request.headers.get("host")) return new NextResponse(null, { status: 403 });
    if (Number(request.headers.get("content-length") || 0) > 12000) return new NextResponse(null, { status: 413 });
    const form = await request.formData();
    const input = String(form.get("q") || "").trim();
    if (input.length > 500) return new NextResponse("Search must be 500 characters or fewer.", { status: 400 });
    const existing = new URLSearchParams();
    for (const key of ["type", "population", "specialty", "minPrice", "maxPrice", "radius", "duration", "amenity", "mat", "matAny", "levelOfCare", "clinicalFocus", "insurance", "insuranceAny", "verified", "availability", "delivery", "virtualState", "sort", "filters"]) {
      for (const value of form.getAll(key)) if (typeof value === "string") existing.append(key, value);
    }
    const currentType: "continued_care" | "sober_living" = existing.get("type") === "continued_care" ? "continued_care" : "sober_living";
    // Ordinary location/filter submissions remain usable when the model is unavailable.
    const result = !input || parseSearchLocation(input)
      ? { mode: "structured" as const, criteria: { ...emptySearch(), location: input, type: currentType } }
      : await interpret(input, currentType);
    const params = interpretationParams(result, input, existing);
    const response = NextResponse.redirect(new URL(`/search?${params}`, request.url), 303);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

}
