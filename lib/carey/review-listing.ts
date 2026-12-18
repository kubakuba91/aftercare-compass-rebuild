import { approximatePublicPoint } from "@/lib/public-location";
import { careyListingSelect, toCareyListing, type CareyListingRecord } from "./listing";

// Internal coordinates are used only by the existing public-location policy.
export const reviewListingSelect = { ...careyListingSelect, id: true, latitude: true, longitude: true, publicLatitude: true, publicLongitude: true } as const;
type ReviewRecord = CareyListingRecord & { id?: string; latitude?: unknown; longitude?: unknown; publicLatitude?: unknown; publicLongitude?: unknown };
function coordinate(value: unknown, max: number) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= max ? number : null;
}
export function toReviewListing(row: ReviewRecord) {
  const listing = toCareyListing(row);
  const point = listing.delivery.virtualOnly ? null : approximatePublicPoint({
    id: row.id || row.slug, publicCity: row.publicCity, publicState: row.publicState,
    latitude: coordinate(row.latitude, 90), longitude: coordinate(row.longitude, 180),
    publicLatitude: coordinate(row.publicLatitude, 90), publicLongitude: coordinate(row.publicLongitude, 180)
  });
  return { ...listing, mapLocation: point ? { latitude: point.lat, longitude: point.lng, approximate: true as const } : null };
}
