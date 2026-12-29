import { normalizeState, offsetCoordinate } from "./public-location";
import { isVirtualOnly } from "./virtual-care";

type Location = {
  slug: string;
  programName: string;
  type: string;
  telehealthMode: string | null;
  publicCity: string;
  publicState: string;
  publicLatitude: unknown;
  publicLongitude: unknown;
};
type Point = { latitude: number; longitude: number };
const {
  lookupByName,
}: {
  lookupByName: (city: string, state: string) => Point[];
} = require("zipcodes");
function valid({ latitude, longitude }: Point) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0)
  );
}
function cityPoint(p: Location) {
  const city = p.publicCity.trim(),
    state = normalizeState(p.publicState);
  if (!city || !state) return null;
  const points = lookupByName(city, state).filter(valid);
  if (!points.length) return null;
  const median = (key: keyof Point) =>
    points.map((pt) => pt[key]).sort((a, b) => a - b)[
      Math.floor(points.length / 2)
    ];
  return { latitude: median("latitude"), longitude: median("longitude") };
}

export function organizationPins(rows: Location[]) {
  const used = new Set<string>();
  return rows.map((p, index) => {
    const virtualOnly = isVirtualOnly(p);
    const coords =
      p.publicLatitude != null && p.publicLongitude != null
        ? {
            latitude: Number(p.publicLatitude),
            longitude: Number(p.publicLongitude),
          }
        : null;
    const point = virtualOnly
      ? null
      : coords && valid(coords)
        ? coords
        : cityPoint(p);
    let mapLocation = null;
    if (point) {
      let { latitude, longitude } = point;
      // Separate coincident public pins so that each can be reached when zoomed in.
      const key = latitude + "," + longitude;
      if (used.has(key))
        [latitude, longitude] = offsetCoordinate(
          [latitude, longitude],
          p.slug,
          500,
        );
      used.add(key);
      mapLocation = { latitude, longitude, approximate: true as const };
    }
    return {
      number: index + 1,
      name: p.programName,
      slug: p.slug,
      virtualOnly,
      mapLocation,
      selectionHref: "#listing-" + p.slug,
    };
  });
}
