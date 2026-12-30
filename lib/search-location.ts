import { Prisma } from "@prisma/client";

import { stateAliases } from "./us-states";
export { stateAliases } from "./us-states";

const states = Object.entries(stateAliases).map(([name, code]) => ({
  name: name.replace(/\b\w/g, letter => letter.toUpperCase()), code,
  coverage: code === "DC" ? "Washington, DC" : name.replace(/\b\w/g, letter => letter.toUpperCase())
}));

function findState(value: string) {
  const lower = value.toLowerCase();
  return states.find(state => state.code.toLowerCase() === lower || state.name.toLowerCase() === lower || state.coverage.toLowerCase() === lower);
}

export function parseSearchLocation(query: string) {
  const value = query.trim().replace(/\s+/g, " ");
  const exact = findState(value);
  if (exact) return { state: exact, city: "" };
  // A comma is an explicit city/state separator. Ambiguous lowercase words
  // such as "in" stay ordinary text when they appear inside a longer query.
  const comma = value.lastIndexOf(",");
  const suffix = comma >= 0 ? value.slice(comma + 1).trim() : value.split(" ").at(-1) || "";
  if (comma < 0 && (!/^[a-z]{2}$/i.test(suffix) || (suffix !== suffix.toUpperCase() && ["in", "or", "me", "hi", "ok", "id"].includes(suffix)))) return null;
  const state = findState(suffix);
  const city = (comma >= 0 ? value.slice(0, comma) : value.slice(0, -suffix.length)).trim();
  return state && city ? { state, city } : null;
}

type SearchLocation = NonNullable<ReturnType<typeof parseSearchLocation>>;

export function searchLocationWhere({ state, city }: SearchLocation): Prisma.AftercareProfileWhereInput {
  return { OR: [
    { AND: [
      { OR: [{ telehealthMode: null }, { telehealthMode: { not: "Virtual only" } }] },
      { OR: [state.code, state.name, state.coverage].map(value => ({ publicState: { equals: value, mode: Prisma.QueryMode.insensitive } })) },
      ...(city ? [{ publicCity: { contains: city, mode: Prisma.QueryMode.insensitive } }] : [])
    ] },
    { type: "continued_care", telehealthMode: "Virtual only", statesServed: { has: state.coverage } }
  ] };
}

export function removeSearchStateHref(query: Record<string, string | string[] | undefined>, location: SearchLocation) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (["q", "page", "selected", "radius"].includes(key)) continue;
    for (const item of Array.isArray(value) ? value : value ? [value] : []) params.append(key, item);
  }
  if (location.city) params.set("q", location.city);
  return `/search?${params.toString()}`;
}
