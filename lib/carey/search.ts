import { Prisma } from "@prisma/client";
import { parseSearchLocation, searchLocationWhere } from "@/lib/search-location";
import { populationFilterValues, populationLabels } from "@/lib/population-labels";

export class CareyInputError extends Error {}
const scalarKeys = ["q", "city", "state", "type", "available", "maxPricePerWeek", "limit", "cursor"];
const arrayKeys = ["population", "insurance", "mat", "amenity", "levelOfCare"];
export type CareySearch = ReturnType<typeof parseCareySearch>;

export function parseCareySearch(params: URLSearchParams) {
  if (params.toString().length > 4096) throw new CareyInputError("Search parameters are too long.");
  for (const key of params.keys()) {
    if (![...scalarKeys, ...arrayKeys].includes(key)) throw new CareyInputError(`Unsupported parameter: ${key}`);
    if (scalarKeys.includes(key) && params.getAll(key).length > 1) throw new CareyInputError(`Provide ${key} once.`);
  }
  const text = (key: string, max = 120) => {
    const value = (params.get(key) ?? "").trim();
    if (value.length > max) throw new CareyInputError(`${key} is too long.`);
    return value;
  };
  const list = (key: string) => {
    const values = params.getAll(key).map(value => value.trim());
    if (values.length > 10 || values.some(value => !value || value.length > 120)) throw new CareyInputError(`Invalid ${key} values.`);
    return Array.from(new Set(values));
  };
  const integer = (key: string, fallback: number | undefined, min: number, max: number) => {
    const value = params.get(key);
    if (value === null) return fallback;
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) {
      throw new CareyInputError(`${key} must be an integer between ${min} and ${max}.`);
    }
    return Number(value);
  };
  const type = text("type") || "sober_living";
  if (type !== "sober_living" && type !== "continued_care") throw new CareyInputError("Invalid program type.");
  const available = text("available");
  if (available && available !== "true" && available !== "false") throw new CareyInputError("available must be true or false.");
  const city = text("city");
  const state = text("state");
  const location = state ? parseSearchLocation(state) : null;
  if (state && (!location || location.city)) throw new CareyInputError("Use a US state code or full state name.");
  if (city && !state) throw new CareyInputError("Provide a state with city to avoid ambiguous locations.");
  const cursor = text("cursor", 200);
  if (cursor && !/^[a-zA-Z0-9_-]+$/.test(cursor)) throw new CareyInputError("Invalid cursor.");
  return {
    q: text("q", 200), city, state: location?.state.code ?? "", type: type as "sober_living" | "continued_care",
    availableOnly: available === "true", maxPricePerWeek: integer("maxPricePerWeek", undefined, 0, 100000),
    limit: integer("limit", 10, 1, 25)!, cursor,
    population: populationLabels(list("population")), insurance: list("insurance"),
    mat: list("mat"), amenity: list("amenity"), levelOfCare: list("levelOfCare")
  };
}

export function careySearchWhere(input: CareySearch, populationOptions: readonly string[] = []): Prisma.AftercareProfileWhereInput {
  const and: Prisma.AftercareProfileWhereInput[] = [{ status: "published" }, { type: input.type }];
  const location = input.state
    ? parseSearchLocation(input.city ? `${input.city}, ${input.state}` : input.state)
    : parseSearchLocation(input.q);
  if (location) and.push(searchLocationWhere(location));
  if (input.q && (input.state || !location)) and.push({ OR: [
    { programName: { contains: input.q, mode: "insensitive" } },
    { publicCity: { contains: input.q, mode: "insensitive" } },
    { publicState: { contains: input.q, mode: "insensitive" } },
    { description: { contains: input.q, mode: "insensitive" } }
  ] });
  if (input.population.length) and.push({ populationServedOptions: { hasSome: populationFilterValues(input.population, populationOptions) } });
  if (input.insurance.length) and.push({ insuranceAccepted: { hasSome: input.insurance } });
  if (input.mat.length) and.push({ matAccepted: { hasSome: input.mat } });
  if (input.amenity.length) and.push({ amenities: { hasSome: input.amenity } });
  if (input.levelOfCare.length) and.push({ levelsOfCare: { hasSome: input.levelOfCare } });
  if (input.maxPricePerWeek !== undefined) and.push({ pricePerWeek: { lte: input.maxPricePerWeek } });
  return { AND: and };
}
