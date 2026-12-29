import {
  OrganizationLink,
  affiliationSelect,
} from "@/components/public/organization-link";
import { ContactProgramDialog } from "@/components/public/contact-program-dialog";
import { normalizePhoneNumber } from "@/lib/phone";
import {
  MapPin,
  Phone,
  House,
  CreditCard,
  Pill,
  Wifi,
  Zap,
  Armchair,
  Bus,
  WashingMachine,
  BedDouble,
  Check,
} from "lucide-react";
import { FavoriteListingButton } from "@/components/public/favorite-listing-button";
import { AdaptiveProfileImage } from "@/components/public/adaptive-profile-image";
import { TrustBadge } from "@/components/public/trust-badge";
import { Badge } from "@/components/ui/badge";
import { Tag } from "@/components/ui/tag";
import { Card } from "@/components/ui/card";
import {
  canDisplayVerifiedBadge,
  canUseLiveAvailability,
  canSubmitReferrals,
  canReceiveDirectReferrals,
} from "@/lib/feature-gates";
import { prisma } from "@/lib/prisma";
import {
  profilePlaceholderAlt,
  profilePlaceholderImage,
} from "@/lib/public-profile-placeholder";
import { richTextToPlainText } from "@/lib/rich-text";
import { cn } from "@/lib/utils";
import { populationLabels } from "@/lib/population-labels";
import { coverageLabel, isVirtualOnly } from "@/lib/virtual-care";
import { Prisma, Role, ProfileType } from "@prisma/client";
import Link from "next/link";
function availabilityText(
  profile: {
    type: string;
    bedsAvailable: number | null;
    acceptingNewPatients: boolean | null;
  },
  canShowLiveAvailability = true,
) {
  if (profile.type === "sober_living") {
    return canShowLiveAvailability &&
      profile.bedsAvailable &&
      profile.bedsAvailable > 0
      ? "Available now"
      : "Call for availability";
  }

  return profile.acceptingNewPatients
    ? "Accepting patients"
    : "Call for availability";
}

function amenityIcon(label: string) {
  if (/wi-?fi|internet/i.test(label)) return Wifi;
  if (/utilities/i.test(label)) return Zap;
  if (/furnish/i.test(label)) return Armchair;
  if (/transport/i.test(label)) return Bus;
  if (/laundry|washer/i.test(label)) return WashingMachine;
  if (/room|bed/i.test(label)) return BedDouble;
  return Check;
}

function compactItems(values: Array<string | null | undefined>, limit: number) {
  const items = Array.from(
    new Set(values.filter((value): value is string => Boolean(value))),
  );
  const visible = items.slice(0, limit);
  const hiddenCount = Math.max(items.length - visible.length, 0);

  return { visible, hiddenCount };
}

function formatPricePerWeek(value: number | null) {
  if (value === null) {
    return null;
  }

  return `$${value}/week`;
}

function formatMoveInCost(value: string | null) {
  const text = value?.trim();

  if (!text) {
    return null;
  }

  const amount = text.match(/\d[\d,]*/)?.[0];

  return amount ? `$${amount} Move-in fee` : `${text} Move-in fee`;
}

export const listingSelect = {
  id: true,
  slug: true,
  programName: true,
  type: true,
  verificationTier: true,
  ownershipStatus: true,
  telehealthMode: true,
  statesServed: true,
  publicCity: true,
  publicState: true,
  publicLatitude: true,
  publicLongitude: true,
  description: true,
  admissionsContactPhone: true,
  totalBeds: true,
  bedsAvailable: true,
  acceptingNewPatients: true,
  populationServedOptions: true,
  specialtyPopulations: true,
  averageLengthOfStay: true,
  pricePerWeek: true,
  moveInCost: true,
  levelsOfCare: true,
  recoveryResidenceLevel: true,
  amenities: true,
  certificationsHeld: true,
  accreditations: true,
  clinicalFocus: true,
  recoverySupportServices: true,
  supportServices: true,
  insuranceAccepted: true,
  matAccepted: true,
  roomTypes: true,
  organization: {
    select: {
      ...affiliationSelect,
      type: true,
      trialEndsAt: true,
      subscriptionPlan: true,
      subscriptionStatus: true,
      stripeSubscriptionId: true,
    },
  },
  images: {
    orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    take: 1,
    select: {
      id: true,
      url: true,
      altText: true,
      focalX: true,
      focalY: true,
      presentationMode: true,
    },
  },
} satisfies Prisma.AftercareProfileSelect;
export async function listingViewer(userId: string | null | undefined) {
  const appUser = userId
    ? await prisma.user.findUnique({
        where: { clerkUserId: userId },
        select: {
          id: true,
          orgId: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          organization: {
            select: {
              name: true,
              phone: true,
              type: true,
              trialEndsAt: true,
              subscriptionPlan: true,
              subscriptionStatus: true,
            },
          },
          favorites: {
            select: { profileId: true },
          },
        },
      })
    : null;
  const isSignedIn = Boolean(userId);
  const canFavorite =
    appUser?.role === Role.referent_admin ||
    appUser?.role === Role.referent_manager;
  const favoriteProfileIds = new Set(
    appUser?.favorites.map((favorite) => favorite.profileId) ?? [],
  );

  return { appUser, isSignedIn, canFavorite, favoriteProfileIds };
}
type ListingProps = {
  profile: Prisma.AftercareProfileGetPayload<{ select: typeof listingSelect }>;
  viewer: Awaited<ReturnType<typeof listingViewer>>;
  number: number;
  matchReasons?: string[];
  distance?: number | null;
  selected?: boolean;
  organizationPage?: boolean;
};
export function ListingCard({
  profile,
  viewer,
  number,
  matchReasons = [],
  distance = null,
  selected = false,
  organizationPage = false,
}: ListingProps) {
  const { appUser, isSignedIn, canFavorite, favoriteProfileIds } = viewer;
  const Title = organizationPage ? "h4" : "h2";
  const populationSummary = Array.from(
    new Set(
      [
        ...populationLabels(profile.populationServedOptions),
        ...profile.specialtyPopulations,
      ]
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  )
    .map((value) => (value === "Adults (18+)" ? "Adults 18+" : value))
    .join(" · ");
  const offerings = compactItems(
    [
      ...profile.certificationsHeld,
      ...(profile.type === ProfileType.sober_living
        ? []
        : profile.accreditations),
      ...(profile.type === ProfileType.sober_living
        ? profile.recoverySupportServices
        : profile.clinicalFocus),
    ],
    3,
  );
  const amenitySummary = compactItems(
    [
      ...profile.amenities,
      ...profile.supportServices,
      ...profile.roomTypes.map((roomType) => `${roomType} rooms`),
    ],
    3,
  );
  const careSummary = compactItems(
    profile.type === ProfileType.sober_living
      ? [profile.recoveryResidenceLevel || ""]
      : profile.levelsOfCare,
    2,
  );
  const insuranceSummary = compactItems(profile.insuranceAccepted, 2);
  const matSummary = compactItems(profile.matAccepted, 2);
  const primaryTags = [
    {
      label:
        profile.type === ProfileType.sober_living
          ? "Residence level"
          : "Level of care",
      summary: careSummary,
      Icon: House,
    },
    { label: "Payment", summary: insuranceSummary, Icon: CreditCard },
    { label: "MAT", summary: matSummary, Icon: Pill },
  ].filter((tag) => tag.summary.visible.length);
  const phone = normalizePhoneNumber(profile.admissionsContactPhone || "");
  const description = richTextToPlainText(profile.description);
  const locationLabel = isVirtualOnly(profile)
    ? `Virtual Only · ${coverageLabel(profile.statesServed)}`
    : [profile.publicCity, profile.publicState].filter(Boolean).join(", ");
  const price = formatPricePerWeek(profile.pricePerWeek);
  const moveInCost = formatMoveInCost(profile.moveInCost);
  const showVerifiedBadge = canDisplayVerifiedBadge(
    profile.organization,
    profile,
  );
  const showLiveAvailability =
    profile.type !== ProfileType.sober_living ||
    canUseLiveAvailability(profile.organization, profile);
  const availabilityLabel = availabilityText(profile, showLiveAvailability);

  return (
    <div
      className="scroll-mt-28 rounded-2xl target:ring-2 target:ring-primary"
      id={`listing-${organizationPage ? profile.slug : profile.id}`}
    >
      <Card
        className={cn(
          "search-result-card relative overflow-hidden p-0",
          selected ? "ring-2 ring-primary ring-offset-2" : null,
        )}
      >
        <div className="search-result-layout">
          <div className="search-result-photo">
            <div className="absolute inset-0">
              {profile.images[0] ? (
                <AdaptiveProfileImage
                  alt={profile.images[0].altText || profile.programName}
                  focalX={profile.images[0].focalX}
                  focalY={profile.images[0].focalY}
                  mode={profile.images[0].presentationMode}
                  sizes="(max-width: 540px) 100vw, (max-width: 1023px) 25vw, 240px"
                  src={profile.images[0].url}
                />
              ) : (
                <AdaptiveProfileImage
                  alt={profilePlaceholderAlt(profile.type)}
                  sizes="(max-width: 540px) 100vw, (max-width: 1023px) 25vw, 240px"
                  src={profilePlaceholderImage(profile.type)}
                />
              )}
              <div className="absolute left-3 top-3 rounded-full bg-white/90 px-2 py-1 text-xs font-semibold">
                {number}
              </div>
            </div>
          </div>
          <div className="search-result-body">
            <div className="search-result-heading">
              <div className="search-result-heading-main">
                <div className="search-result-title-row">
                  <Link
                    className="search-result-title"
                    href={`/profiles/${profile.slug}`}
                  >
                    <Title>{profile.programName}</Title>
                  </Link>
                  {showVerifiedBadge ? (
                    <TrustBadge
                      compact
                      isVerified
                      verificationTier={profile.verificationTier}
                    />
                  ) : null}
                  {availabilityLabel !== "Call for availability" ? (
                    <Badge tone="availability">{availabilityLabel}</Badge>
                  ) : null}
                </div>
                {populationSummary ? (
                  <p className="text-sm text-muted-foreground">
                    {populationSummary}
                  </p>
                ) : null}
                {!organizationPage && (
                  <OrganizationLink org={profile.organization} />
                )}
                {locationLabel ? (
                  <p className="search-result-location">
                    <MapPin aria-hidden="true" size={15} />
                    {locationLabel}
                    {distance !== null && Number.isFinite(distance) ? (
                      <span
                        aria-label={`Approximately ${distance.toFixed(1)} miles from search location`}
                      >
                        · ~{distance.toFixed(1)} mi from search location
                      </span>
                    ) : null}
                  </p>
                ) : null}
              </div>
              {price || moveInCost ? (
                <div className="search-result-price">
                  {price ? (
                    <p className="search-result-price-main">
                      {price.replace("/week", "")}
                      <small>/week</small>
                    </p>
                  ) : null}
                  {moveInCost ? (
                    <p className="search-result-fee">{moveInCost}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="search-result-details">
              {primaryTags.length ? (
                <div className="flex flex-wrap gap-2">
                  {primaryTags.map(({ label, summary, Icon }) => (
                    <Tag key={label}>
                      <Icon
                        aria-hidden="true"
                        className="mt-0.5 shrink-0"
                        size={14}
                      />
                      <span
                        title={`${label}: ${summary.visible.join(" · ")}${summary.hiddenCount ? ` · +${summary.hiddenCount} more (see profile)` : ""}`}
                      >
                        {label === "MAT"
                          ? "MAT accepted"
                          : summary.visible
                              .map((value) =>
                                label === "Residence level"
                                  ? value.replace(
                                      /^(Level [IVX]+).*$/,
                                      "$1 Recovery Residence",
                                    )
                                  : value,
                              )
                              .join(" · ")}
                        {label !== "MAT" && summary.hiddenCount
                          ? ` +${summary.hiddenCount}`
                          : ""}
                      </span>
                    </Tag>
                  ))}
                </div>
              ) : null}
              {offerings.visible.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {offerings.visible.map((item) => (
                    <Tag key={item} variant="secondary">
                      {item}
                    </Tag>
                  ))}
                  {offerings.hiddenCount ? (
                    <span className="px-1 py-0.5 text-xs font-medium text-primary">
                      +{offerings.hiddenCount} more
                    </span>
                  ) : null}
                </div>
              ) : null}
              {matchReasons.length ? (
                <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950">
                  <p className="font-semibold">Why this matches</p>
                  <ul className="mt-1 grid gap-1">
                    {matchReasons.map((reason) => (
                      <li key={reason} className="flex gap-2">
                        <Check
                          aria-hidden="true"
                          size={15}
                          className="mt-0.5 shrink-0"
                        />
                        {reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {description ? (
                <p className="search-result-description">{description}</p>
              ) : null}
              {amenitySummary.visible.length ? (
                <p className="search-result-amenities">
                  {amenitySummary.visible.map((item) => {
                    const Icon = amenityIcon(item);
                    return (
                      <Tag key={item} variant="tertiary">
                        <Icon aria-hidden="true" size={15} />
                        {item}
                      </Tag>
                    );
                  })}
                  {amenitySummary.hiddenCount ? (
                    <Tag variant="tertiary">
                      +{amenitySummary.hiddenCount} more
                    </Tag>
                  ) : null}
                </p>
              ) : null}
            </div>
            <div className="search-result-footer">
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-2">
                  {phone ? (
                    <a
                      className="search-result-call focus-ring"
                      href={`tel:${phone}`}
                      aria-label={`Call ${profile.programName} for availability`}
                    >
                      <Phone aria-hidden="true" size={16} />
                      Call for availability
                    </a>
                  ) : null}
                  <ContactProgramDialog
                    profile={{
                      id: profile.id,
                      slug: profile.slug,
                      name: profile.programName,
                    }}
                    contact={
                      appUser
                        ? {
                            name: [appUser.firstName, appUser.lastName]
                              .filter(Boolean)
                              .join(" "),
                            email: appUser.email,
                            phone:
                              appUser.phone ||
                              appUser.organization?.phone ||
                              "",
                          }
                        : undefined
                    }
                    referralContact={
                      appUser?.role.startsWith("referent") &&
                      canSubmitReferrals(appUser.organization) &&
                      canReceiveDirectReferrals(profile.organization, profile)
                        ? {
                            name: [appUser.firstName, appUser.lastName]
                              .filter(Boolean)
                              .join(" "),
                            email: appUser.email,
                            phone:
                              appUser.phone ||
                              appUser.organization?.phone ||
                              "",
                            organization: appUser.organization?.name || "",
                          }
                        : undefined
                    }
                  />
                </div>
              </div>
              <FavoriteListingButton
                large
                canFavorite={canFavorite}
                initialFavorited={favoriteProfileIds.has(profile.id)}
                isSignedIn={isSignedIn}
                profileId={profile.id}
                programName={profile.programName}
              />
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
