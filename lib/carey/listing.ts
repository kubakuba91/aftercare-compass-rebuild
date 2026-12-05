import { Prisma } from "@prisma/client";
import { canDisplayVerifiedBadge, canUseLiveAvailability } from "@/lib/feature-gates";
import { populationLabels } from "@/lib/population-labels";
import { publicSeoUrl } from "@/lib/profile-seo";
import { richTextToPlainText } from "@/lib/rich-text";

// Only this projection can reach the connector. Organization fields are used
// internally for the same public availability and verification gates as the UI.
export const careyListingSelect = {
  slug: true, programName: true, type: true, publicCity: true, publicState: true,
  description: true, websiteUrl: true, admissionsContactPhone: true,
  populationServedOptions: true, specialtyPopulations: true, levelsOfCare: true,
  amenities: true, insuranceAccepted: true, matAccepted: true, pricePerWeek: true,
  telehealthMode: true, statesServed: true, bedsAvailable: true,
  bedsAvailableUpdatedAt: true, acceptingNewPatients: true, acceptingNewPatientsUpdatedAt: true,
  ownershipStatus: true, verificationTier: true,
  organization: { select: { type: true, subscriptionPlan: true, subscriptionStatus: true, trialEndsAt: true } }
} satisfies Prisma.AftercareProfileSelect;
export type CareyListingRecord = Prisma.AftercareProfileGetPayload<{ select: typeof careyListingSelect }>;

export function toCareyListing(profile: CareyListingRecord) {
  const continued = profile.type === "continued_care";
  const visible = continued || canUseLiveAvailability(profile.organization, profile);
  const available = continued ? profile.acceptingNewPatients === true : visible && (profile.bedsAvailable ?? 0) > 0;
  const safeWebsite = (value: string | null) => {
    try { const url = new URL(value ?? ""); return ["https:", "http:"].includes(url.protocol) ? url.href : null; } catch { return null; }
  };
  return {
    slug: profile.slug, name: profile.programName, type: profile.type,
    profileUrl: publicSeoUrl(`/profiles/${encodeURIComponent(profile.slug)}`),
    location: { city: profile.publicCity, state: profile.publicState },
    description: richTextToPlainText(profile.description).slice(0, 4000),
    population: populationLabels(profile.populationServedOptions), specialtyPopulations: profile.specialtyPopulations,
    levelsOfCare: profile.levelsOfCare, amenities: profile.amenities,
    insuranceAccepted: profile.insuranceAccepted, matAccepted: profile.matAccepted,
    pricePerWeek: profile.pricePerWeek, currency: "USD" as const,
    delivery: { virtualOnly: profile.telehealthMode === "Virtual only", statesServed: profile.statesServed },
    availability: {
      status: available ? "reported_available" as const : "contact_program" as const,
      bedsAvailable: !continued && visible ? profile.bedsAvailable : null,
      acceptingNewPatients: continued ? profile.acceptingNewPatients : null,
      reportedAt: visible ? (continued ? profile.acceptingNewPatientsUpdatedAt : profile.bedsAvailableUpdatedAt)?.toISOString() ?? null : null,
      requiresConfirmation: true as const
    },
    verified: canDisplayVerifiedBadge(profile.organization, profile),
    contact: { phone: profile.admissionsContactPhone, website: safeWebsite(profile.websiteUrl) }
  };
}
