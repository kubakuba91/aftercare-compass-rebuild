import { getAftercarePlan } from "@/lib/feature-gates";
import { canStartSoberLivingTrial } from "@/lib/sober-living-trial";
import { startAdminSoberLivingTrial } from "./actions";
import Link from "next/link";
import Image from "next/image";
import { Suspense } from "react";
import { BarChart3 } from "lucide-react";
import { AnalyticsPanel } from "./analytics-panel";
import { UsersPanel } from "./users-panel";
import { Users } from "lucide-react";
import { analyticsRange } from "@/lib/analytics-report";
import { redirect } from "next/navigation";
import { Building2, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, FileCheck2, FileUp, Flag, Handshake, Home, Inbox, ListChecks, PlusCircle, Search } from "lucide-react";
import {
  AdminReviewStatus,
  AdminReviewSubjectType,
  LeadStatus,
  OrganizationType,
  Prisma,
  ProfileOwnershipStatus,
  ProfileStatus,
  ProfileType,
  ReferralStatus,
  Role,
  SubscriptionStatus
} from "@prisma/client";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ConfirmSubmitButton } from "@/components/dashboard/confirm-submit-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TransientToast } from "@/components/ui/transient-toast";
import {
  RowActionsMenu,
  RowActionsMenuButton,
  RowActionsMenuDivider,
  RowActionsMenuLabel,
  RowActionsMenuLink
} from "@/components/ui/row-actions-menu";
import { getProtectedAppUser } from "@/lib/protected-routing";
import { formatDate, formatValue as formatDisplayValue } from "@/lib/format-utils";
import { getProfileOptionGroups, profileOptionCategories, profileOptionCategoryKeys } from "@/lib/profile-options";
import { prisma } from "@/lib/prisma";
import { getSearchFilterSettings, searchFilterDefinitions } from "@/lib/search-filter-settings";
import { extendOrganizationTrial, addProfileOption, moveSearchFilterSetting, reviewOnboardingSubmission, reviewProfileClaimRequest, sendAdminBedAvailabilityTextCheck, sendProfileClaimOutreach, updateAdminProfileStatus, updateProfileOptionLabel, updateProfileOptionStatus, updateProfileOptionVisibility, updateSearchFilterSetting } from "./actions";
import { DataSettingsCategoryTabs } from "./data-settings-category-tabs";

export const dynamic = "force-dynamic";

const adminTabs = [
  { key: "overview", label: "Overview", icon: ClipboardCheck },
  { key: "organizations", label: "Organizations", icon: Building2 },
  { key: "users", label: "Users", icon: Users },
  { key: "profiles", label: "Homes & Programs", icon: Home },
  { key: "requests", label: "Referrals & Leads", icon: Inbox },
  { key: "claims", label: "Claims", icon: Handshake },
  { key: "verification", label: "Verification", icon: FileCheck2 },
  { key: "data-settings", label: "Data Settings", icon: ListChecks },
  { key: "analytics", label: "Analytics", icon: BarChart3 }
] as const;

type AdminTab = (typeof adminTabs)[number]["key"];
const profileSortKeys = ["name", "organization", "location", "type", "claim", "verification"] as const;
type ProfileSortKey = (typeof profileSortKeys)[number];
type SortDirection = "asc" | "desc";

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function positiveInteger(value: string | string[] | undefined, fallback: number) {
  const parsed = Number(firstQueryValue(value));
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function asProfileSortKey(value: string | string[] | undefined): ProfileSortKey {
  const selected = firstQueryValue(value);
  return profileSortKeys.includes(selected as ProfileSortKey) ? selected as ProfileSortKey : "name";
}

function asSortDirection(value: string | string[] | undefined): SortDirection {
  return firstQueryValue(value) === "desc" ? "desc" : "asc";
}

function profileOrderBy(sort: ProfileSortKey, direction: SortDirection): Prisma.AftercareProfileOrderByWithRelationInput[] {
  const tieBreaker: Prisma.AftercareProfileOrderByWithRelationInput = { programName: "asc" };

  if (sort === "organization") return [{ organization: { name: direction } }, tieBreaker];
  if (sort === "location") return [{ publicState: direction }, { publicCity: direction }, tieBreaker];
  if (sort === "type") return [{ type: direction }, tieBreaker];
  if (sort === "claim") return [{ ownershipStatus: direction }, tieBreaker];
  if (sort === "verification") return [{ verificationTier: direction }, tieBreaker];
  return [{ programName: direction }];
}

function asAdminTab(value: string | string[] | undefined): AdminTab {
  const selected = Array.isArray(value) ? value[0] : value;
  return adminTabs.some((tab) => tab.key === selected) ? selected as AdminTab : "overview";
}

function asProfileOptionCategory(value: string | string[] | undefined) {
  const selected = Array.isArray(value) ? value[0] : value;

  return profileOptionCategoryKeys().includes(selected as ReturnType<typeof profileOptionCategoryKeys>[number])
    ? selected as ReturnType<typeof profileOptionCategoryKeys>[number]
    : profileOptionCategoryKeys()[0];
}

function formatValue(value: string | null | undefined) {
  return formatDisplayValue(value, { fallback: "Not set", titleCase: true });
}

function organizationLabel(type: OrganizationType) {
  if (type === OrganizationType.referent) {
    return "Referent";
  }

  if (type === OrganizationType.aftercare_continued_care) {
    return "Continued Care";
  }

  return "Sober Living";
}

function profileLabel(type: ProfileType) {
  return type === ProfileType.sober_living ? "Sober Living" : "Continued Care";
}

function reviewSubjectLabel(type: AdminReviewSubjectType) {
  return type === AdminReviewSubjectType.referent_org ? "Referent" : "Home / Program";
}

function statusTone(status: string): "neutral" | "verified" | "warning" | "success" {
  if (["active", "published", "accepted", "placed", "approved"].includes(status)) {
    return "success";
  }

  if (["under_review", "pending", "new", "draft", "trialing"].includes(status)) {
    return "warning";
  }

  if (["verified"].includes(status)) {
    return "verified";
  }

  return "neutral";
}

function availabilityText(profile: {
  type: ProfileType;
  bedsAvailable: number | null;
  acceptingNewPatients: boolean | null;
}) {
  if (profile.type === ProfileType.sober_living) {
    return `${profile.bedsAvailable ?? 0} beds`;
  }

  return profile.acceptingNewPatients ? "Accepting" : "Not accepting";
}

function SummaryCards({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {items.map(([label, value]) => (
        <Card className="p-4" key={label}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-2 text-3xl font-semibold">{value}</p>
        </Card>
      ))}
    </div>
  );
}

function trendLabel(current: number, previous: number, suffix = "") {
  const difference = current - previous;

  if (difference === 0) {
    return {
      label: "No change",
      tone: "neutral" as const
    };
  }

  if (previous === 0) {
    return {
      label: `${difference > 0 ? "+" : ""}${difference}${suffix}`,
      tone: difference > 0 ? "success" as const : "warning" as const
    };
  }

  const percentChange = Math.round((difference / previous) * 100);

  return {
    label: `${percentChange > 0 ? "+" : ""}${percentChange}%`,
    tone: percentChange > 0 ? "success" as const : "warning" as const
  };
}

function AnalyticsCards({
  items
}: {
  items: Array<{
    label: string;
    value: string;
    detail: string;
    trend: ReturnType<typeof trendLabel>;
  }>;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <Card className="p-4" key={item.label}>
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</p>
            <Badge className="shrink-0" tone={item.trend.tone}>{item.trend.label}</Badge>
          </div>
          <p className="mt-3 text-3xl font-semibold">{item.value}</p>
          <p className="mt-2 text-sm text-muted-foreground">{item.detail}</p>
        </Card>
      ))}
    </div>
  );
}

export default async function AdminDashboardPage({
  searchParams
}: {
  searchParams: Promise<{
    tab?: string | string[];
    days?: string | string[];
    dataCategory?: string | string[];
    reviewMessage?: string | string[];
    organizationSearch?: string | string[];
    profileSearch?: string | string[];
    profileOwnership?: string | string[];
    profileSort?: string | string[];
    profileDirection?: string | string[];
    profilePage?: string | string[];
    profilePageSize?: string | string[];
    userSearch?: string | string[];
    userRole?: string | string[];
    userStatus?: string | string[];
    userJoined?: string | string[];
    userPage?: string | string[];
  }>;
}) {
  const [query, appUser] = await Promise.all([
    searchParams,
    getProtectedAppUser("/dashboard/admin")
  ]);
  const activeTab = asAdminTab(query.tab);
  const activeDataCategory = asProfileOptionCategory(query.dataCategory);
  const dataSettingCategories = profileOptionCategoryKeys();
  const activeDataCategoryIndex = Math.max(0, dataSettingCategories.indexOf(activeDataCategory));
  const previousDataCategory =
    dataSettingCategories[(activeDataCategoryIndex - 1 + dataSettingCategories.length) % dataSettingCategories.length];
  const nextDataCategory = dataSettingCategories[(activeDataCategoryIndex + 1) % dataSettingCategories.length];
  const reviewMessage = firstQueryValue(query.reviewMessage);
  const organizationSearchValue = firstQueryValue(query.organizationSearch);
  const organizationSearchTerm = organizationSearchValue?.trim() ?? "";
  const organizationSearchLower = organizationSearchTerm.toLowerCase();
  const profileSearchValue = firstQueryValue(query.profileSearch);
  const profileSearchTerm = profileSearchValue?.trim() ?? "";
  const profileOwnershipValue = firstQueryValue(query.profileOwnership);
  const profileOwnership = Object.values(ProfileOwnershipStatus).includes(profileOwnershipValue as ProfileOwnershipStatus)
    ? profileOwnershipValue as ProfileOwnershipStatus
    : null;
  const selectedProfileSort = asProfileSortKey(query.profileSort);
  const selectedProfileDirection = asSortDirection(query.profileDirection);
  const profilePage = positiveInteger(query.profilePage, 1);
  const requestedProfilePageSize = positiveInteger(query.profilePageSize, 25);
  const profilePageSize = [25, 50, 100].includes(requestedProfilePageSize) ? requestedProfilePageSize : 25;
  const profileWhere: Prisma.AftercareProfileWhereInput = {
    ...(profileSearchTerm
      ? {
        OR: [
          { programName: { contains: profileSearchTerm, mode: Prisma.QueryMode.insensitive } },
          { publicCity: { contains: profileSearchTerm, mode: Prisma.QueryMode.insensitive } },
          { publicState: { contains: profileSearchTerm, mode: Prisma.QueryMode.insensitive } },
          { organization: { name: { contains: profileSearchTerm, mode: Prisma.QueryMode.insensitive } } }
        ]
      }
      : {}),
    ...(profileOwnership ? { ownershipStatus: profileOwnership } : {})
  };
  const profileTableParams = new URLSearchParams({
    tab: "profiles",
    profileSort: selectedProfileSort,
    profileDirection: selectedProfileDirection,
    profilePageSize: profilePageSize.toString()
  });
  if (profileSearchTerm) profileTableParams.set("profileSearch", profileSearchTerm);
  if (profileOwnership) profileTableParams.set("profileOwnership", profileOwnership);
  const profileTableHref = (overrides: Record<string, string | null>) => {
    const params = new URLSearchParams(profileTableParams);
    Object.entries(overrides).forEach(([key, value]) => value === null ? params.delete(key) : params.set(key, value));
    return `/dashboard/admin?${params.toString()}`;
  };
  const profileSortHref = (sort: ProfileSortKey) => profileTableHref({
    profileSort: sort,
    profileDirection: selectedProfileSort === sort && selectedProfileDirection === "asc" ? "desc" : "asc",
    profilePage: null
  });
  const clearProfileSearchParams = new URLSearchParams({ tab: "profiles" });
  if (profileOwnership) clearProfileSearchParams.set("profileOwnership", profileOwnership);
  clearProfileSearchParams.set("profileSort", selectedProfileSort);
  clearProfileSearchParams.set("profileDirection", selectedProfileDirection);
  clearProfileSearchParams.set("profilePageSize", profilePageSize.toString());
  const organizationSearchTypes = organizationSearchTerm
    ? [
        organizationSearchLower.includes("referent") ? OrganizationType.referent : null,
        organizationSearchLower.includes("sober") ? OrganizationType.aftercare_sober_living : null,
        organizationSearchLower.includes("continued") || organizationSearchLower.includes("care")
          ? OrganizationType.aftercare_continued_care
          : null
      ].filter((type): type is OrganizationType => Boolean(type))
    : [];
  const organizationSearchStatuses = organizationSearchTerm
    ? Object.values(SubscriptionStatus).filter((status) => formatValue(status).toLowerCase().includes(organizationSearchLower))
    : [];
  const currentPeriodStart = new Date();
  currentPeriodStart.setDate(currentPeriodStart.getDate() - 30);
  const previousPeriodStart = new Date();
  previousPeriodStart.setDate(previousPeriodStart.getDate() - 60);

  if (appUser.role !== Role.system_admin) {
    redirect("/dashboard");
  }

  const [
    orgCounts,
    profileCounts,
    referralCounts,
    leadCounts,
    currentNewProfiles,
    previousNewProfiles,
    currentReferrals,
    previousReferrals,
    currentLeads,
    previousLeads,
    currentReferralResponses,
    previousReferralResponses,
    organizations,
    profileTotal,
    profiles,
    referrals,
    leads,
    profileClaims,
    applicationReviews,
    verificationDocuments,
    flags,
    profileOptionGroups,
    searchFilterSettings
  ] = await Promise.all([
    prisma.organization.groupBy({
      by: ["type"],
      _count: { _all: true }
    }),
    prisma.aftercareProfile.groupBy({
      by: ["type", "status"],
      _count: { _all: true }
    }),
    prisma.referral.groupBy({
      by: ["status"],
      _count: { _all: true }
    }),
    prisma.lead.groupBy({
      by: ["status"],
      _count: { _all: true }
    }),
    prisma.aftercareProfile.count({
      where: { createdAt: { gte: currentPeriodStart } }
    }),
    prisma.aftercareProfile.count({
      where: { createdAt: { gte: previousPeriodStart, lt: currentPeriodStart } }
    }),
    prisma.referral.count({
      where: { createdAt: { gte: currentPeriodStart } }
    }),
    prisma.referral.count({
      where: { createdAt: { gte: previousPeriodStart, lt: currentPeriodStart } }
    }),
    prisma.lead.count({
      where: { createdAt: { gte: currentPeriodStart } }
    }),
    prisma.lead.count({
      where: { createdAt: { gte: previousPeriodStart, lt: currentPeriodStart } }
    }),
    prisma.referral.count({
      where: {
        createdAt: { gte: currentPeriodStart },
        NOT: { status: ReferralStatus.pending }
      }
    }),
    prisma.referral.count({
      where: {
        createdAt: { gte: previousPeriodStart, lt: currentPeriodStart },
        NOT: { status: ReferralStatus.pending }
      }
    }),
    prisma.organization.findMany({
      where: organizationSearchTerm
        ? {
            OR: [
              { name: { contains: organizationSearchTerm, mode: Prisma.QueryMode.insensitive } },
              { email: { contains: organizationSearchTerm, mode: Prisma.QueryMode.insensitive } },
              { phone: { contains: organizationSearchTerm, mode: Prisma.QueryMode.insensitive } },
              { subscriptionPlan: { contains: organizationSearchTerm, mode: Prisma.QueryMode.insensitive } },
              ...(organizationSearchStatuses.length ? [{ subscriptionStatus: { in: organizationSearchStatuses } }] : []),
              ...(organizationSearchTypes.length ? [{ type: { in: organizationSearchTypes } }] : [])
            ]
          }
        : undefined,
      orderBy: [{ type: "asc" }, { name: "asc" }],
      take: 50,
      select: {
        id: true,
        name: true,
        type: true,
        email: true,
        phone: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
        stripeSubscriptionId: true,
        trialStartedAt: true,
        trialEndsAt: true,
        createdAt: true,
        _count: {
          select: {
            users: true,
            profiles: true,
            leads: true,
            aftercareReferrals: true,
            referentReferrals: true
          }
        }
      }
    }),
    prisma.aftercareProfile.count({ where: profileWhere }),
    prisma.aftercareProfile.findMany({
      where: profileWhere,
      orderBy: profileOrderBy(selectedProfileSort, selectedProfileDirection),
      skip: (profilePage - 1) * profilePageSize,
      take: profilePageSize,
      select: {
        id: true,
        slug: true,
        programName: true,
        type: true,
        status: true,
        ownershipStatus: true,
        admissionsContactEmail: true,
        lastClaimOutreachAt: true,
        verificationTier: true,
        publicCity: true,
        publicState: true,
        bedsAvailable: true,
        acceptingNewPatients: true,
        updatedAt: true,
        organization: {
          select: {
            id: true,
            name: true,
            type: true,
            _count: { select: { users: true } }
          }
        },
        _count: {
          select: {
            referrals: true,
            leads: true
          }
        }
      }
    }),
    prisma.referral.findMany({
      orderBy: { createdAt: "desc" },
      take: 35,
      select: {
        id: true,
        status: true,
        caseManagerOrganization: true,
        caseManagerName: true,
        clientAgeRange: true,
        preferredStartWindow: true,
        createdAt: true,
        aftercareProfile: {
          select: {
            programName: true,
            slug: true
          }
        },
        referentOrg: {
          select: {
            name: true
          }
        }
      }
    }),
    prisma.lead.findMany({
      orderBy: { createdAt: "desc" },
      take: 35,
      select: {
        id: true,
        status: true,
        name: true,
        email: true,
        createdAt: true,
        profile: {
          select: {
            programName: true,
            slug: true
          }
        },
        aftercareOrg: {
          select: {
            name: true
          }
        }
      }
    }),
    prisma.profileClaimRequest.findMany({
      orderBy: [{ status: "asc" }, { submittedAt: "desc" }],
      take: 75,
      select: {
        id: true,
        status: true,
        claimantName: true,
        claimantEmail: true,
        claimantPhone: true,
        claimantRole: true,
        claimantOrganization: true,
        relationshipToProgram: true,
        notes: true,
        reviewerNotes: true,
        submittedAt: true,
        reviewedAt: true,
        profile: {
          select: {
            id: true,
            slug: true,
            programName: true,
            type: true,
            publicCity: true,
            publicState: true,
            ownershipStatus: true,
            organization: {
              select: {
                name: true
              }
            }
          }
        },
        claimantUser: {
          select: {
            email: true,
            organization: {
              select: {
                name: true,
                type: true
              }
            }
          }
        },
        reviewedByUser: {
          select: {
            email: true
          }
        }
      }
    }),
    prisma.adminReview.findMany({
      orderBy: [{ status: "asc" }, { submittedAt: "desc" }],
      take: 75,
      select: {
        id: true,
        subjectType: true,
        status: true,
        submittedByEmail: true,
        reviewerNotes: true,
        submittedAt: true,
        reviewedAt: true,
        organization: {
          select: {
            name: true,
            type: true,
            email: true
          }
        },
        profile: {
          select: {
            programName: true,
            slug: true,
            type: true,
            publicCity: true,
            publicState: true,
            verificationTier: true
          }
        },
        reviewedByUser: {
          select: {
            email: true
          }
        }
      }
    }),
    prisma.verificationDocument.findMany({
      orderBy: { submittedAt: "desc" },
      take: 50,
      select: {
        id: true,
        documentType: true,
        status: true,
        submittedAt: true,
        expiresAt: true,
        profile: {
          select: {
            programName: true,
            slug: true,
            verificationTier: true,
            organization: {
              select: {
                name: true
              }
            }
          }
        }
      }
    }),
    prisma.flag.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        flagType: true,
        status: true,
        createdAt: true,
        profile: {
          select: {
            programName: true,
            slug: true
          }
        }
      }
    }),
    getProfileOptionGroups({ includeInactive: true }),
    getSearchFilterSettings()
  ]);

  const countOrganizations = (type: OrganizationType) =>
    orgCounts.find((item) => item.type === type)?._count._all ?? 0;
  const countProfiles = (status?: ProfileStatus, type?: ProfileType) =>
    profileCounts
      .filter((item) => (status ? item.status === status : true) && (type ? item.type === type : true))
      .reduce((sum, item) => sum + item._count._all, 0);
  const countReferrals = (status?: ReferralStatus) =>
    referralCounts
      .filter((item) => status ? item.status === status : true)
      .reduce((sum, item) => sum + item._count._all, 0);
  const countLeads = (status?: LeadStatus) =>
    leadCounts
      .filter((item) => status ? item.status === status : true)
      .reduce((sum, item) => sum + item._count._all, 0);
  const pendingDocumentVerificationCount = verificationDocuments.filter((document) => document.status === "pending").length;
  const pendingProfileVerificationCount = applicationReviews.filter(
    (review) =>
      review.status === AdminReviewStatus.pending &&
      review.subjectType === AdminReviewSubjectType.aftercare_profile
  ).length;
  const pendingVerificationCount = pendingDocumentVerificationCount + pendingProfileVerificationCount;
  const pendingClaimCount = profileClaims.filter((claim) => claim.status === "pending").length;
  const openFlagCount = flags.filter((flag) => flag.status === "open").length;
  const currentReferralResponseRate = currentReferrals ? Math.round((currentReferralResponses / currentReferrals) * 100) : 0;
  const previousReferralResponseRate = previousReferrals ? Math.round((previousReferralResponses / previousReferrals) * 100) : 0;
  const dataSettingCategoryTabs = dataSettingCategories.map((category) => ({
    key: category,
    label: profileOptionCategories[category].label,
    activeCount: profileOptionGroups[category].filter((option) => option.isActive).length
  }));
  const profilePageCount = Math.max(1, Math.ceil(profileTotal / profilePageSize));
  const profileRangeStart = profileTotal ? (profilePage - 1) * profilePageSize + 1 : 0;
  const profileRangeEnd = Math.min(profilePage * profilePageSize, profileTotal);
  const profileSortIndicator = (sort: ProfileSortKey) => selectedProfileSort === sort
    ? selectedProfileDirection === "asc" ? "↑" : "↓"
    : "↕";
  const recentRequests = [
    ...referrals.map((referral) => ({
      id: referral.id,
      kind: "Referral" as const,
      status: referral.status,
      requester: referral.referentOrg.name,
      requesterDetail: `Case manager: ${referral.caseManagerName || referral.caseManagerOrganization || "Not set"}`,
      profileName: referral.aftercareProfile.programName,
      profileHref: `/profiles/${referral.aftercareProfile.slug}?preview=1`,
      details: `${formatValue(referral.clientAgeRange)} · ${formatValue(referral.preferredStartWindow)}`,
      submittedAt: referral.createdAt
    })),
    ...leads.map((lead) => ({
      id: lead.id,
      kind: "Lead" as const,
      status: lead.status,
      requester: lead.name,
      requesterDetail: lead.email,
      profileName: lead.profile.programName,
      profileHref: `/profiles/${lead.profile.slug}?preview=1`,
      details: `To ${lead.aftercareOrg.name}`,
      submittedAt: lead.createdAt
    }))
  ].sort((first, second) => second.submittedAt.getTime() - first.submittedAt.getTime());

  return (
    <main className="shell py-8">
      {reviewMessage ? <TransientToast message={reviewMessage} /> : null}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div className="flex items-start gap-4">
          <Image
            alt="Aftercare Compass"
            className="mt-1 rounded-2xl"
            height={48}
            priority
            src="/brand/ac-favicon.png"
            width={48}
          />
          <div>
            <Badge tone="verified">System admin</Badge>
            <h1 className="mt-3 text-3xl font-semibold">Marketplace controls</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
              Platform-wide visibility across aftercare supply, referent demand, referrals,
              public leads, and verification work.
            </p>
          </div>
        </div>
        <SignOutButton />
      </div>

      <nav className="ac-tabs mt-6" aria-label="System admin dashboard sections">
        {adminTabs.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.key;

          return (
            <Link
              className="focus-ring ac-tab"
              data-active={selected ? "true" : "false"}
              href={`/dashboard/admin?tab=${tab.key}`}
              key={tab.key}
            >
              <Icon size={16} />
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {activeTab === "users" ? <UsersPanel query={query} /> : null}

      {activeTab === "analytics" ? (
        <Suspense key={analyticsRange(query.days)} fallback={<p className="mt-6 text-sm text-muted-foreground" role="status">Loading analytics reports…</p>}>
          <AnalyticsPanel days={analyticsRange(query.days)} />
        </Suspense>
      ) : null}

      {activeTab === "overview" ? (
        <div className="mt-6 grid gap-6">
          <AnalyticsCards
            items={[
              {
                label: "New homes/programs",
                value: currentNewProfiles.toString(),
                detail: "Last 30 days",
                trend: trendLabel(currentNewProfiles, previousNewProfiles)
              },
              {
                label: "Total referrals",
                value: currentReferrals.toString(),
                detail: "Last 30 days",
                trend: trendLabel(currentReferrals, previousReferrals)
              },
              {
                label: "Public leads",
                value: currentLeads.toString(),
                detail: "Last 30 days",
                trend: trendLabel(currentLeads, previousLeads)
              },
              {
                label: "Referral response rate",
                value: `${currentReferralResponseRate}%`,
                detail: `${currentReferralResponses} of ${currentReferrals} referrals responded`,
                trend: trendLabel(currentReferralResponseRate, previousReferralResponseRate, " pts")
              }
            ]}
          />

          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Admin queue</h2>
                <p className="mt-2 text-sm text-muted-foreground">Work that needs system admin attention.</p>
              </div>
              <Badge tone="warning">
                {pendingVerificationCount + pendingClaimCount + countReferrals(ReferralStatus.pending) + countLeads(LeadStatus.new) + openFlagCount} open
              </Badge>
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {[
                {
                  title: "Verification review",
                  count: pendingVerificationCount,
                  description: "Profile verification requests and documents need review.",
                  href: "/dashboard/admin?tab=verification"
                },
                {
                  title: "Referral response",
                  count: countReferrals(ReferralStatus.pending),
                  description: "Referrals still need provider action.",
                  href: "/dashboard/admin?tab=requests"
                },
                {
                  title: "Public lead follow-up",
                  count: countLeads(LeadStatus.new),
                  description: "New public leads are in provider inboxes.",
                  href: "/dashboard/admin?tab=requests"
                },
                {
                  title: "Profile claims",
                  count: pendingClaimCount,
                  description: "Ownership claims need review.",
                  href: "/dashboard/admin?tab=claims"
                },
                {
                  title: "Marketplace quality",
                  count: openFlagCount,
                  description: "Open profile flags need review.",
                  href: "/dashboard/admin?tab=verification"
                }
              ].map((item) => (
                <Link className="focus-ring ac-panel-card block p-4 transition hover:border-primary/40 hover:bg-surface" href={item.href} key={item.title}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold">{item.title}</p>
                    <Badge tone={item.count ? "warning" : "success"}>{item.count.toString()}</Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{item.description}</p>
                </Link>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {activeTab === "organizations" ? (
        <div className="mt-6 grid gap-4">
          <SummaryCards
            items={[
              ["Aftercare orgs", (countOrganizations(OrganizationType.aftercare_sober_living) + countOrganizations(OrganizationType.aftercare_continued_care)).toString()],
              ["Referent orgs", countOrganizations(OrganizationType.referent).toString()],
              ["Sober living orgs", countOrganizations(OrganizationType.aftercare_sober_living).toString()],
              ["Continued care orgs", countOrganizations(OrganizationType.aftercare_continued_care).toString()]
            ]}
          />
          <Card>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="flex items-center gap-3">
                <Building2 className="text-primary" size={24} />
                <h2 className="text-xl font-semibold">Organizations</h2><Link className="text-sm underline" href="/dashboard/admin/organizations">Suggested associations</Link>
              </div>
              <form className="flex w-full items-center gap-2 lg:w-[420px]" method="get">
                <input name="tab" type="hidden" value="organizations" />
                <label className="sr-only" htmlFor="organizationSearch">Search organizations</label>
                <div className="focus-within:ring-ring flex min-h-10 flex-1 items-center gap-2 rounded-full border border-border bg-white px-4 shadow-sm focus-within:ring-2">
                  <Search aria-hidden="true" className="shrink-0 text-muted-foreground" size={16} />
                  <input
                    className="!min-h-0 min-w-0 flex-1 appearance-none !border-0 !bg-transparent !p-0 text-sm font-medium !shadow-none outline-none placeholder:text-muted-foreground focus:!border-0 focus:!shadow-none focus:ring-0"
                    defaultValue={organizationSearchTerm}
                    id="organizationSearch"
                    name="organizationSearch"
                    placeholder="Search organizations"
                    type="search"
                  />
                </div>
                <button className="sr-only" type="submit">Search</button>
                {organizationSearchTerm ? (
                  <Link
                    className="focus-ring inline-flex min-h-10 items-center justify-center rounded-full border border-border bg-white px-3 text-sm font-semibold shadow-sm"
                    href="/dashboard/admin?tab=organizations"
                  >
                    Clear
                  </Link>
                ) : null}
              </form>
            </div>
            {organizationSearchTerm ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Showing {organizations.length} {organizations.length === 1 ? "result" : "results"} for &quot;{organizationSearchTerm}&quot;.
              </p>
            ) : null}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-3 pr-4">Organization</th>
                  <th className="py-3 pr-4">Type</th>
                  <th className="py-3 pr-4">Users</th>
                  <th className="py-3 pr-4">Profiles</th>
                  <th className="py-3 pr-4">Requests</th>
                  <th className="py-3 pr-4">Subscription</th>
                  <th className="py-3 pr-4">Created</th>
                </tr>
              </thead>
              <tbody>
                {organizations.length ? organizations.map((organization) => {
                  const requestCount = organization._count.leads + organization._count.aftercareReferrals + organization._count.referentReferrals;

                  return (
                    <tr className="border-b border-border last:border-0" key={organization.id}>
                      <td className="py-4 pr-4">
                        <p className="font-semibold">{organization.name}</p>{organization.type!=="referent"&&!organization.id.startsWith("system-unclaimed-")&&<Link className="text-sm underline" href={"/dashboard/admin/organizations?org="+organization.id}>Manage programs & access</Link>}
                        <p className="mt-1 text-xs text-muted-foreground">{organization.email || organization.phone || "No contact listed"}</p>
                      </td>
                      <td className="py-4 pr-4"><Badge>{organizationLabel(organization.type)}</Badge></td>
                      <td className="py-4 pr-4">{organization._count.users}</td>
                      <td className="py-4 pr-4">{organization._count.profiles}</td>
                      <td className="py-4 pr-4">{requestCount}</td>
                      <td className="py-4 pr-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {organization.subscriptionPlan ? (
                            <Badge>{organization.type === "referent" ? formatValue(organization.subscriptionPlan) : getAftercarePlan(organization).label}</Badge>
                          ) : null}
                          <Badge tone={statusTone(organization.subscriptionStatus || "draft")}>
                            {organization.subscriptionStatus === "trialing" && organization.trialEndsAt && organization.trialEndsAt <= new Date() ? "Trial expired" : formatValue(organization.subscriptionStatus || "Not set")}
                          </Badge>
                          {canStartSoberLivingTrial(organization) ? (
                            <form action={startAdminSoberLivingTrial}>
                              <input type="hidden" name="orgId" value={organization.id} />
                              <ConfirmSubmitButton
                                className="focus-ring inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-muted"
                                message={`Start a 30-day Aftercare Basic trial for ${organization.name}? It starts now, requires no card, and will not charge automatically.`}
                              >
                                Start trial
                              </ConfirmSubmitButton>
                            </form>
                          ) : null}
                        </div>
                        {canStartSoberLivingTrial(organization) ? (
                          <p className="mt-1.5 max-w-[15rem] whitespace-normal text-xs leading-5 text-muted-foreground">
                            <span className="block">Aftercare Basic · 30 days</span>
                            <span className="block">No card required</span>
                          </p>
                        ) : null}
                        {["referent", "aftercare_sober_living"].includes(organization.type) && organization.subscriptionStatus === "trialing" && !organization.stripeSubscriptionId && organization.trialStartedAt && organization.trialEndsAt ? (
                          <details className="mt-2 text-sm"><summary className="cursor-pointer">Trial {formatDate(organization.trialStartedAt)} – {formatDate(organization.trialEndsAt)} · Extend</summary>
                            <form action={extendOrganizationTrial} className="mt-3 grid gap-2">
                              <input type="hidden" name="orgId" value={organization.id} />
                              <label>Additional days<input className="block rounded border p-2" type="number" name="days" min="1" max="90" defaultValue="30" required /></label>
                              <label>Reason<input className="block rounded border p-2" name="reason" maxLength={500} required /></label>
                              <button className="focus-ring ac-button ac-button--secondary">Extend trial</button>
                            </form>
                          </details>
                        ) : null}
                      </td>
                      <td className="py-4 pr-4 text-muted-foreground">{formatDate(organization.createdAt)}</td>
                    </tr>
                  );
                }) : (
                  <tr>
                    <td className="py-8 text-center text-sm text-muted-foreground" colSpan={7}>
                      No organizations found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </Card>
        </div>
      ) : null}

      {activeTab === "profiles" ? (
        <div className="mt-6 grid gap-4">
          <SummaryCards
            items={[
              ["Published profiles", countProfiles(ProfileStatus.published).toString()],
              ["Draft profiles", countProfiles(ProfileStatus.draft).toString()],
              ["Sober living profiles", countProfiles(undefined, ProfileType.sober_living).toString()],
              ["Continued care profiles", countProfiles(undefined, ProfileType.continued_care).toString()]
            ]}
          />
          <Card>
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="flex items-center gap-3">
                  <Home className="text-primary" size={24} />
                  <h2 className="text-xl font-semibold">Homes & programs</h2>
                </div>
                <form className="flex w-full items-center gap-2 lg:w-[420px]" method="get">
                  <input name="tab" type="hidden" value="profiles" />
                  {profileOwnership ? <input name="profileOwnership" type="hidden" value={profileOwnership} /> : null}
                  <input name="profileSort" type="hidden" value={selectedProfileSort} />
                  <input name="profileDirection" type="hidden" value={selectedProfileDirection} />
                  <input name="profilePageSize" type="hidden" value={profilePageSize} />
                  <label className="sr-only" htmlFor="profileSearch">Search homes and programs</label>
                  <div className="focus-within:ring-ring flex min-h-10 flex-1 items-center gap-2 rounded-full border border-border bg-white px-4 shadow-sm focus-within:ring-2">
                    <Search aria-hidden="true" className="shrink-0 text-muted-foreground" size={16} />
                    <input
                      className="!min-h-0 min-w-0 flex-1 appearance-none !border-0 !bg-transparent !p-0 text-sm font-medium !shadow-none outline-none placeholder:text-muted-foreground focus:!border-0 focus:!shadow-none focus:ring-0"
                      defaultValue={profileSearchTerm}
                      id="profileSearch"
                      name="profileSearch"
                      placeholder="Search homes"
                      type="search"
                    />
                  </div>
                  <button className="sr-only" type="submit">Search</button>
                  {profileSearchTerm ? (
                    <Link
                      className="focus-ring inline-flex min-h-10 items-center justify-center rounded-full border border-border bg-white px-3 text-sm font-semibold shadow-sm"
                      href={`/dashboard/admin?${clearProfileSearchParams.toString()}`}
                    >
                      Clear
                    </Link>
                  ) : null}
                </form>
                <form className="flex items-center gap-2" method="get">
                  <input name="tab" type="hidden" value="profiles" />
                  {profileSearchTerm ? <input name="profileSearch" type="hidden" value={profileSearchTerm} /> : null}
                  <input name="profileSort" type="hidden" value={selectedProfileSort} />
                  <input name="profileDirection" type="hidden" value={selectedProfileDirection} />
                  <input name="profilePageSize" type="hidden" value={profilePageSize} />
                  <label className="sr-only" htmlFor="profileOwnership">Filter by claim status</label>
                  <select
                    className="min-h-10 rounded-full border border-border bg-white px-3 text-sm font-semibold shadow-sm"
                    defaultValue={profileOwnership || ""}
                    id="profileOwnership"
                    name="profileOwnership"
                  >
                    <option value="">All claim statuses</option>
                    <option value={ProfileOwnershipStatus.claimed}>Claimed</option>
                    <option value={ProfileOwnershipStatus.unclaimed}>Unclaimed</option>
                    <option value={ProfileOwnershipStatus.claim_pending}>Claim pending</option>
                  </select>
                  <button className="focus-ring min-h-10 rounded-full border border-border bg-white px-3 text-sm font-semibold shadow-sm" type="submit">
                    Apply
                  </button>
                </form>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <form className="flex items-center gap-2" method="get">
                  <input name="tab" type="hidden" value="profiles" />
                  {profileSearchTerm ? <input name="profileSearch" type="hidden" value={profileSearchTerm} /> : null}
                  {profileOwnership ? <input name="profileOwnership" type="hidden" value={profileOwnership} /> : null}
                  <input name="profileSort" type="hidden" value={selectedProfileSort} />
                  <input name="profileDirection" type="hidden" value={selectedProfileDirection} />
                  <label className="sr-only" htmlFor="profilePageSize">Rows per page</label>
                  <select
                    className="min-h-10 rounded-full border border-border bg-white px-3 text-sm font-semibold shadow-sm"
                    defaultValue={profilePageSize}
                    id="profilePageSize"
                    name="profilePageSize"
                  >
                    <option value="25">25 rows</option>
                    <option value="50">50 rows</option>
                    <option value="100">100 rows</option>
                  </select>
                  <button className="focus-ring min-h-10 rounded-full border border-border bg-white px-3 text-sm font-semibold shadow-sm" type="submit">
                    Apply
                  </button>
                </form>
                <details className="group relative">
                  <summary className="focus-ring inline-flex min-h-10 cursor-pointer list-none items-center justify-center gap-2 rounded-full border border-border bg-white px-4 text-sm font-semibold shadow-sm transition hover:border-primary/40">
                    <PlusCircle size={16} />
                    Add listing
                    <ChevronDown className="transition group-open:rotate-180" size={16} />
                  </summary>
                  <div className="absolute right-0 z-20 mt-2 grid min-w-64 overflow-hidden rounded-md border border-border bg-white p-1 text-sm font-semibold shadow-lg">
                    <Link className="rounded-sm px-3 py-2 transition hover:bg-surface-secondary" href="/dashboard/admin/profiles/new?type=sober_living">
                      Sober Living Home
                    </Link>
                    <Link className="rounded-sm px-3 py-2 transition hover:bg-surface-secondary" href="/dashboard/admin/profiles/new?type=continued_care">
                      Continued Care Program
                    </Link>
                    <div className="my-1 border-t border-border" />
                    <Link className="flex items-center gap-2 rounded-sm px-3 py-2 transition hover:bg-surface-secondary" href="/dashboard/admin/imports">
                      <FileUp size={16} />
                      Bulk upload CSV
                    </Link>
                  </div>
                </details>
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Showing {profileRangeStart}–{profileRangeEnd} of {profileTotal} {profileTotal === 1 ? "profile" : "profiles"}
              {profileSearchTerm ? <> matching &quot;{profileSearchTerm}&quot;</> : null}
              {profileOwnership ? <> with status {formatValue(profileOwnership)}</> : null}.
            </p>
            <div className="mt-5 max-h-[70vh] overflow-auto rounded-md border border-border">
              <table className="w-full min-w-[1240px] border-separate border-spacing-0 text-left text-sm">
              <thead className="sticky top-0 z-10 bg-white text-xs uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_var(--border)]">
                <tr>
                  <th className="px-4 py-3">
                    <Link className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={profileSortHref("name")}>
                      Name <span aria-hidden="true">{profileSortIndicator("name")}</span>
                    </Link>
                  </th>
                  <th className="py-3 pr-4">
                    <Link className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={profileSortHref("organization")}>
                      Organization <span aria-hidden="true">{profileSortIndicator("organization")}</span>
                    </Link>
                  </th>
                  <th className="py-3 pr-4">
                    <Link className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={profileSortHref("location")}>
                      City / State <span aria-hidden="true">{profileSortIndicator("location")}</span>
                    </Link>
                  </th>
                  <th className="py-3 pr-4">
                    <Link className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={profileSortHref("type")}>
                      Type <span aria-hidden="true">{profileSortIndicator("type")}</span>
                    </Link>
                  </th>
                  <th className="py-3 pr-4">
                    <Link className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={profileSortHref("claim")}>
                      Claim status
                      <span aria-hidden="true">{profileSortIndicator("claim")}</span>
                    </Link>
                  </th>
                  <th className="py-3 pr-4">
                    <Link className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={profileSortHref("verification")}>
                      Verification <span aria-hidden="true">{profileSortIndicator("verification")}</span>
                    </Link>
                  </th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Availability</th>
                  <th className="py-3 pr-4">Requests</th>
                  <th className="py-3 pr-4">Last contacted</th>
                  <th className="py-3 pr-4">Updated</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {profiles.length ? profiles.map((profile) => (
                  <tr className="border-b border-border last:border-0" key={profile.id}>
                    <td className="py-4 pl-4 pr-4">
                      {profile.status === ProfileStatus.published ? (
                        <Link className="font-semibold underline-offset-4 hover:underline" href={`/profiles/${profile.slug}?preview=1`}>
                          {profile.programName}
                        </Link>
                      ) : (
                        <span className="font-semibold">{profile.programName}</span>
                      )}
                    </td>
                    <td className="py-4 pr-4">
                      <p className="font-medium">{profile.organization.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{profile.organization._count.users} users</p>
                    </td>
                    <td className="py-4 pr-4 text-muted-foreground">
                      {[profile.publicCity, profile.publicState].filter(Boolean).join(", ") || "Not set"}
                    </td>
                    <td className="py-4 pr-4"><Badge>{profileLabel(profile.type)}</Badge></td>
                    <td className="py-4 pr-4">
                      <Badge tone={profile.ownershipStatus === ProfileOwnershipStatus.claimed ? "success" : profile.ownershipStatus === ProfileOwnershipStatus.unclaimed ? "warning" : "neutral"}>
                        {formatValue(profile.ownershipStatus)}
                      </Badge>
                    </td>
                    <td className="py-4 pr-4">
                      <Badge tone={profile.verificationTier >= 2 ? "verified" : "neutral"}>
                        {profile.verificationTier >= 2 ? `Tier ${profile.verificationTier} verified` : "Unverified"}
                      </Badge>
                    </td>
                    <td className="py-4 pr-4">
                      <Badge tone={statusTone(profile.status)}>{formatValue(profile.status)}</Badge>
                    </td>
                    <td className="py-4 pr-4">{availabilityText(profile)}</td>
                    <td className="py-4 pr-4">{profile._count.referrals + profile._count.leads}</td>
                    <td className="py-4 pr-4 text-muted-foreground">
                      {profile.lastClaimOutreachAt ? formatDate(profile.lastClaimOutreachAt) : "Never"}
                    </td>
                    <td className="py-4 pr-4 text-muted-foreground">{formatDate(profile.updatedAt)}</td>
                    <td className="py-4 text-right">
                      <RowActionsMenu label={`${profile.programName} actions`}>
                        <RowActionsMenuLabel>Listing actions</RowActionsMenuLabel>
                        {profile.status === ProfileStatus.published ? (
                          <RowActionsMenuLink
                            description="Open the public profile in admin preview mode."
                            href={`/profiles/${profile.slug}?preview=1`}
                          >
                            View profile
                          </RowActionsMenuLink>
                        ) : null}
                        <RowActionsMenuLink
                          description="Update this listing's profile details."
                          href={`/dashboard/admin/profiles/${profile.id}/edit`}
                        >
                          Edit listing
                        </RowActionsMenuLink>
                        {profile.type === ProfileType.sober_living ? (
                          <form action={sendAdminBedAvailabilityTextCheck}>
                            <input name="profileId" type="hidden" value={profile.id} />
                            <input name="returnTo" type="hidden" value="profiles" />
                            <ConfirmSubmitButton
                              className="block w-full rounded-md px-3 py-2 text-left text-sm transition hover:bg-surface-secondary"
                              message={`Send a bed check text for ${profile.programName}?`}
                            >
                              <span className="font-semibold">Send bed check</span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                Text the home&apos;s SMS-enabled manager.
                              </span>
                            </ConfirmSubmitButton>
                          </form>
                        ) : null}
                        {profile.ownershipStatus === ProfileOwnershipStatus.unclaimed ? (
                          <>
                            <RowActionsMenuDivider />
                            {profile.admissionsContactEmail ? (
                              <form action={sendProfileClaimOutreach}>
                                <input name="profileId" type="hidden" value={profile.id} />
                                <ConfirmSubmitButton
                                  className="block w-full rounded-md px-3 py-2 text-left text-sm transition hover:bg-surface-secondary"
                                  message={`Send a claim invitation to ${profile.admissionsContactEmail}?`}
                                >
                                  <span className="font-semibold">Send claim invitation</span>
                                  <span className="mt-0.5 block text-xs text-muted-foreground">
                                    Email {profile.admissionsContactEmail}. Limited to once every 14 days.
                                  </span>
                                </ConfirmSubmitButton>
                              </form>
                            ) : (
                              <p className="px-3 py-2 text-xs text-muted-foreground">
                                Add an intake contact email to send a claim invitation.
                              </p>
                            )}
                          </>
                        ) : null}
                        <RowActionsMenuDivider />
                        {profile.status === ProfileStatus.unpublished ? (
                          <form action={updateAdminProfileStatus}>
                            <input name="profileId" type="hidden" value={profile.id} />
                            <RowActionsMenuButton
                              description="Move this listing back to draft status."
                              name="status"
                              value={ProfileStatus.draft}
                            >
                              Restore as draft
                            </RowActionsMenuButton>
                          </form>
                        ) : (
                          <form action={updateAdminProfileStatus}>
                            <input name="profileId" type="hidden" value={profile.id} />
                            <ConfirmSubmitButton
                              className="block w-full rounded-md px-3 py-2 text-left text-sm text-destructive transition hover:bg-surface-secondary"
                              message="Unpublish this home/program? It will be removed from public search without deleting its data."
                              name="status"
                              value={ProfileStatus.unpublished}
                            >
                              <span className="font-semibold">Unpublish listing</span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                Hide this listing from the public marketplace.
                              </span>
                            </ConfirmSubmitButton>
                          </form>
                        )}
                      </RowActionsMenu>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td className="py-8 text-center text-sm text-muted-foreground" colSpan={12}>
                      No homes or programs found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">Page {Math.min(profilePage, profilePageCount)} of {profilePageCount}</p>
              <div className="flex items-center gap-2">
                {profilePage > 1 ? (
                  <Link className="focus-ring inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-white px-4 text-sm font-semibold" href={profileTableHref({ profilePage: (profilePage - 1).toString() })}>
                    Previous
                  </Link>
                ) : (
                  <span className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-muted px-4 text-sm font-semibold text-muted-foreground">Previous</span>
                )}
                {profilePage < profilePageCount ? (
                  <Link className="focus-ring inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground" href={profileTableHref({ profilePage: (profilePage + 1).toString() })}>
                    Next
                  </Link>
                ) : (
                  <span className="inline-flex min-h-10 items-center justify-center rounded-md bg-muted px-4 text-sm font-semibold text-muted-foreground">Next</span>
                )}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {activeTab === "data-settings" ? (
        <div className="mt-6 grid gap-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-3">
                  <ListChecks className="text-primary" size={24} />
                  <h2 className="text-xl font-semibold">Data settings</h2>
                </div>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                  Manage public search filters and the dropdown options used in onboarding, profile editing, and listing creation.
                  Existing profile values are preserved when a filter or option is disabled.
                </p>
              </div>
            </div>
            <section className="ac-panel-card mt-6 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold">Public search filters</h3>
                  <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                    Control which core filters appear, their order, whether they are required, and whether supported filters accept one or multiple values.
                  </p>
                </div>
                <Badge tone="neutral">{searchFilterSettings.filter((setting) => setting.isActive).length} active</Badge>
              </div>
              <div className="mt-4 divide-y divide-border overflow-hidden rounded-md border border-border bg-white">
                {searchFilterSettings.map((setting, index) => {
                  const definition = searchFilterDefinitions[setting.key];

                  return (
                    <div className="grid gap-3 p-4 xl:grid-cols-[minmax(220px,1.2fr)_minmax(560px,3fr)_auto] xl:items-end" key={setting.key}>
                      <div>
                        <p className="font-semibold">{setting.label}</p>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">{definition.description}</p>
                      </div>
                      <form action={updateSearchFilterSetting} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                        <input name="key" type="hidden" value={setting.key} />
                        <label className="grid gap-1 text-xs font-semibold text-muted-foreground sm:col-span-2">
                          Display label
                          <input className="min-h-10 rounded-md border border-border bg-white px-3 text-sm text-foreground" defaultValue={setting.label} name="label" required />
                        </label>
                        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
                          Status
                          <select className="min-h-10 rounded-md border border-border bg-white px-2 text-sm text-foreground" defaultValue={String(setting.isActive)} name="isActive">
                            <option value="true">Active</option>
                            <option value="false">Off</option>
                          </select>
                        </label>
                        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
                          Requirement
                          <select className="min-h-10 rounded-md border border-border bg-white px-2 text-sm text-foreground" defaultValue={String(setting.isRequired)} name="isRequired">
                            <option value="false">Optional</option>
                            <option value="true">Required</option>
                          </select>
                        </label>
                        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
                          Selection
                          <select className="min-h-10 rounded-md border border-border bg-white px-2 text-sm text-foreground disabled:bg-muted" defaultValue={setting.selectionMode} disabled={!definition.configurableSelectionMode} name="selectionMode">
                            <option value="single">Single</option>
                            <option value="multiple">Multiple</option>
                          </select>
                          {!definition.configurableSelectionMode ? <input name="selectionMode" type="hidden" value={setting.selectionMode} /> : null}
                        </label>
                        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
                          Sober living
                          <select className="min-h-10 rounded-md border border-border bg-white px-2 text-sm text-foreground disabled:bg-muted" defaultValue={String(setting.showForSoberLiving)} disabled={!definition.showForSoberLiving} name="showForSoberLiving">
                            <option value="true">Show</option>
                            <option value="false">Hide</option>
                          </select>
                          {!definition.showForSoberLiving ? <input name="showForSoberLiving" type="hidden" value="false" /> : null}
                        </label>
                        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
                          Continued care
                          <select className="min-h-10 rounded-md border border-border bg-white px-2 text-sm text-foreground disabled:bg-muted" defaultValue={String(setting.showForContinuedCare)} disabled={!definition.showForContinuedCare} name="showForContinuedCare">
                            <option value="true">Show</option>
                            <option value="false">Hide</option>
                          </select>
                          {!definition.showForContinuedCare ? <input name="showForContinuedCare" type="hidden" value="false" /> : null}
                        </label>
                        <button className="focus-ring min-h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground sm:col-span-2 lg:col-span-3 xl:col-span-6" type="submit">
                          Save filter
                        </button>
                      </form>
                      <div className="flex gap-2 xl:justify-end">
                        <form action={moveSearchFilterSetting}>
                          <input name="key" type="hidden" value={setting.key} />
                          <button aria-label={`Move ${setting.label} up`} className="focus-ring inline-flex size-10 items-center justify-center rounded-md border border-border bg-white text-sm font-semibold disabled:bg-muted disabled:text-muted-foreground" disabled={index === 0} name="direction" value="up">↑</button>
                        </form>
                        <form action={moveSearchFilterSetting}>
                          <input name="key" type="hidden" value={setting.key} />
                          <button aria-label={`Move ${setting.label} down`} className="focus-ring inline-flex size-10 items-center justify-center rounded-md border border-border bg-white text-sm font-semibold disabled:bg-muted disabled:text-muted-foreground" disabled={index === searchFilterSettings.length - 1} name="direction" value="down">↓</button>
                        </form>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
            <div className="mt-8 border-t border-border pt-6">
              <h3 className="text-lg font-semibold">Filter and profile option values</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Add, rename, disable, and target individual choices without removing values already saved to profiles.
              </p>
            </div>
            <div className="ac-category-tabs-row mt-6">
              <Link
                aria-label={`Previous data settings category: ${profileOptionCategories[previousDataCategory].label}`}
                className="focus-ring inline-flex min-h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-white text-foreground shadow-sm transition hover:bg-surface-secondary"
                href={`/dashboard/admin?tab=data-settings&dataCategory=${previousDataCategory}`}
              >
                <ChevronLeft aria-hidden="true" size={18} />
              </Link>
              <DataSettingsCategoryTabs
                activeCategory={activeDataCategory}
                categories={dataSettingCategoryTabs}
              />
              <Link
                aria-label={`Next data settings category: ${profileOptionCategories[nextDataCategory].label}`}
                className="focus-ring inline-flex min-h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-white text-foreground shadow-sm transition hover:bg-surface-secondary"
                href={`/dashboard/admin?tab=data-settings&dataCategory=${nextDataCategory}`}
              >
                <ChevronRight aria-hidden="true" size={18} />
              </Link>
            </div>
            {(() => {
              const category = activeDataCategory;
              const meta = profileOptionCategories[category];
              const options = profileOptionGroups[category];

              return (
                <section className="ac-panel-card mt-6 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold">{meta.label}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">{meta.description}</p>
                    </div>
                    <Badge tone="neutral">
                      {options.filter((option) => option.isActive).length} active
                    </Badge>
                  </div>
                  <form action={addProfileOption} className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <input name="category" type="hidden" value={category} />
                    <label className="sr-only" htmlFor={`${category}-label`}>Add {meta.label}</label>
                    <input
                      className="min-h-10 flex-1 rounded-md border border-border bg-white px-3 text-sm"
                      id={`${category}-label`}
                      name="label"
                      placeholder={`Add ${meta.label.toLowerCase()} option`}
                      required
                    />
                    <button className="focus-ring inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground" type="submit">
                      Add option
                    </button>
                  </form>
                  <div className="mt-4 divide-y divide-border overflow-hidden rounded-md border border-border bg-white">
                    {options.map((option) => (
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3" key={option.id}>
                        <div className="min-w-0 flex-1">
                          <form action={updateProfileOptionLabel} className="flex flex-col gap-2 sm:flex-row">
                            <input name="optionId" type="hidden" value={option.id} />
                            <input name="category" type="hidden" value={category} />
                            <label className="sr-only" htmlFor={`${option.id}-edit-label`}>
                              Edit {option.label}
                            </label>
                            <input
                              className="min-h-9 min-w-0 flex-1 rounded-md border border-border bg-white px-3 text-sm font-semibold"
                              defaultValue={option.label}
                              id={`${option.id}-edit-label`}
                              name="label"
                              required
                            />
                            <button
                              className="focus-ring inline-flex min-h-9 items-center justify-center rounded-md border border-border px-3 text-sm font-semibold"
                              type="submit"
                            >
                              Save
                            </button>
                          </form>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {option.isActive ? "Available in dropdowns" : "Disabled for new selections"}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <form action={updateProfileOptionVisibility}>
                              <input name="optionId" type="hidden" value={option.id} />
                              <input name="category" type="hidden" value={category} />
                              <input name="visibility" type="hidden" value="sober_living" />
                              <button
                                aria-pressed={option.showForSoberLiving}
                                className="focus-ring inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition data-[active=true]:border-emerald-300 data-[active=true]:bg-emerald-50 data-[active=true]:text-emerald-800 data-[active=false]:border-border data-[active=false]:bg-white data-[active=false]:text-muted-foreground data-[active=false]:opacity-60"
                                data-active={option.showForSoberLiving ? "true" : "false"}
                                type="submit"
                              >
                                {option.showForSoberLiving ? <span aria-hidden="true">✓</span> : null}
                                Sober living
                              </button>
                            </form>
                            <form action={updateProfileOptionVisibility}>
                              <input name="optionId" type="hidden" value={option.id} />
                              <input name="category" type="hidden" value={category} />
                              <input name="visibility" type="hidden" value="continued_care" />
                              <button
                                aria-pressed={option.showForContinuedCare}
                                className="focus-ring inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition data-[active=true]:border-emerald-300 data-[active=true]:bg-emerald-50 data-[active=true]:text-emerald-800 data-[active=false]:border-border data-[active=false]:bg-white data-[active=false]:text-muted-foreground data-[active=false]:opacity-60"
                                data-active={option.showForContinuedCare ? "true" : "false"}
                                type="submit"
                              >
                                {option.showForContinuedCare ? <span aria-hidden="true">✓</span> : null}
                                Continued care
                              </button>
                            </form>
                          </div>
                        </div>
                        <form action={updateProfileOptionStatus}>
                          <input name="optionId" type="hidden" value={option.id} />
                          <input name="category" type="hidden" value={category} />
                          <button
                            aria-label={`${option.isActive ? "Disable" : "Enable"} ${option.label}`}
                            aria-pressed={option.isActive}
                            className="focus-ring inline-flex min-h-9 items-center gap-3 rounded-full border border-border bg-white px-2.5 py-1 text-sm font-semibold shadow-sm transition data-[active=true]:border-emerald-200 data-[active=true]:bg-emerald-50 data-[active=true]:text-emerald-800 data-[active=false]:text-muted-foreground"
                            data-active={option.isActive ? "true" : "false"}
                            name="isActive"
                            type="submit"
                            value={option.isActive ? "false" : "true"}
                          >
                            <span
                              className="relative inline-flex h-5 w-9 shrink-0 rounded-full bg-muted transition data-[active=true]:bg-emerald-500"
                              data-active={option.isActive ? "true" : "false"}
                            >
                              <span
                                className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform data-[active=true]:translate-x-4"
                                data-active={option.isActive ? "true" : "false"}
                              />
                            </span>
                            <span>{option.isActive ? "Active" : "Off"}</span>
                          </button>
                        </form>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}
          </Card>
        </div>
      ) : null}

      {activeTab === "requests" ? (
        <div className="mt-6 grid gap-4">
          <SummaryCards
            items={[
              ["Open referrals", countReferrals(ReferralStatus.pending).toString()],
              ["New public leads", countLeads(LeadStatus.new).toString()],
              ["Total referrals", countReferrals().toString()],
              ["Total public leads", countLeads().toString()]
            ]}
          />
          <Card>
            <h2 className="text-xl font-semibold">Recent requests</h2>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4">Type</th>
                    <th className="py-3 pr-4">Requester</th>
                    <th className="py-3 pr-4">Profile</th>
                    <th className="py-3 pr-4">Details</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRequests.length ? recentRequests.map((request) => (
                    <tr className="border-b border-border last:border-0" key={`${request.kind}-${request.id}`}>
                      <td className="py-4 pr-4">
                        <Badge tone={request.kind === "Referral" ? "verified" : "neutral"}>{request.kind}</Badge>
                      </td>
                      <td className="py-4 pr-4">
                        <p className="font-semibold">{request.requester}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{request.requesterDetail}</p>
                      </td>
                      <td className="py-4 pr-4">
                        <Link className="font-medium underline-offset-4 hover:underline" href={request.profileHref}>
                          {request.profileName}
                        </Link>
                      </td>
                      <td className="py-4 pr-4 text-muted-foreground">{request.details}</td>
                      <td className="py-4 pr-4">
                        <Badge tone={statusTone(request.status)}>{formatValue(request.status)}</Badge>
                      </td>
                      <td className="py-4 pr-4 text-muted-foreground">{formatDate(request.submittedAt)}</td>
                    </tr>
                  )) : (
                    <tr>
                      <td className="py-8 text-center text-sm text-muted-foreground" colSpan={6}>
                        No referrals or public leads yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {activeTab === "claims" ? (
        <div className="mt-6 grid gap-4">
          <SummaryCards
            items={[
              ["Pending claims", pendingClaimCount.toString()],
              ["Total claims", profileClaims.length.toString()],
              ["Approved claims", profileClaims.filter((claim) => claim.status === "approved").length.toString()],
              ["Rejected claims", profileClaims.filter((claim) => claim.status === "rejected").length.toString()]
            ]}
          />
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-3">
                <Handshake className="text-primary" size={24} />
                <h2 className="text-xl font-semibold">Profile claims</h2>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                Review ownership requests for unclaimed homes and programs before transferring dashboard access.
              </p>
            </div>
            <Badge tone="warning">{pendingClaimCount} pending</Badge>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-3 pr-4">Profile</th>
                  <th className="py-3 pr-4">Claimant</th>
                  <th className="py-3 pr-4">Relationship</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Submitted</th>
                  <th className="py-3 pr-4">Review</th>
                </tr>
              </thead>
              <tbody>
                {profileClaims.map((claim) => (
                  <tr className="border-b border-border align-top last:border-0" key={claim.id}>
                    <td className="py-4 pr-4">
                      <Link className="font-semibold underline-offset-4 hover:underline" href={`/profiles/${claim.profile.slug}?preview=1`}>
                        {claim.profile.programName}
                      </Link>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {profileLabel(claim.profile.type)} · {[claim.profile.publicCity, claim.profile.publicState].filter(Boolean).join(", ")}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Current org: {claim.profile.organization.name}
                      </p>
                    </td>
                    <td className="py-4 pr-4">
                      <p className="font-semibold">{claim.claimantName}</p>
                      <p className="mt-1 text-muted-foreground">{claim.claimantEmail}</p>
                      {claim.claimantPhone ? <p className="mt-1 text-muted-foreground">{claim.claimantPhone}</p> : null}
                      <p className="mt-2 text-xs text-muted-foreground">
                        Account org: {claim.claimantUser?.organization?.name || "Not connected"}
                      </p>
                    </td>
                    <td className="max-w-sm py-4 pr-4">
                      <p className="font-medium">{claim.claimantRole || "Role not listed"} · {claim.claimantOrganization || "Organization not listed"}</p>
                      <p className="mt-2 leading-6 text-muted-foreground">{claim.relationshipToProgram || "No relationship details provided."}</p>
                      {claim.notes ? <p className="mt-2 text-xs leading-5 text-muted-foreground">Notes: {claim.notes}</p> : null}
                    </td>
                    <td className="py-4 pr-4">
                      <Badge tone={statusTone(claim.status)}>{formatValue(claim.status)}</Badge>
                      {claim.reviewedByUser ? (
                        <p className="mt-2 text-xs text-muted-foreground">By {claim.reviewedByUser.email}</p>
                      ) : null}
                    </td>
                    <td className="py-4 pr-4 text-muted-foreground">
                      {formatDate(claim.submittedAt)}
                      {claim.reviewedAt ? <p className="mt-1 text-xs">Reviewed {formatDate(claim.reviewedAt)}</p> : null}
                    </td>
                    <td className="py-4 pr-4">
                      {claim.status === "pending" ? (
                        <form action={reviewProfileClaimRequest} className="grid gap-2">
                          <input name="claimRequestId" type="hidden" value={claim.id} />
                          <textarea
                            className="min-h-16 rounded-md border border-border p-2 text-sm"
                            name="reviewerNotes"
                            placeholder="Optional notes"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              className="focus-ring min-h-9 rounded-md border border-border bg-white px-3 text-sm font-semibold"
                              name="decision"
                              value="rejected"
                            >
                              Reject
                            </button>
                            <button
                              className="focus-ring min-h-9 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground"
                              name="decision"
                              value="approved"
                            >
                              Approve claim
                            </button>
                          </div>
                        </form>
                      ) : (
                        <p className="max-w-xs text-sm text-muted-foreground">{claim.reviewerNotes || "No notes added."}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!profileClaims.length ? (
              <p className="ac-panel-card mt-4 p-4 text-sm text-muted-foreground">
                No profile claims have been submitted yet.
              </p>
            ) : null}
          </div>
        </Card>
        </div>
      ) : null}

      {activeTab === "verification" ? (
        <div className="mt-6 grid gap-4">
          <SummaryCards
            items={[
              ["Profile verification", pendingProfileVerificationCount.toString()],
              ["Document verification", pendingDocumentVerificationCount.toString()],
              ["Open flags", openFlagCount.toString()],
              ["Total verification reviews", applicationReviews.length.toString()]
            ]}
          />
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.7fr)]">
          <Card className="xl:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-3">
                  <FileCheck2 className="text-primary" size={24} />
                  <h2 className="text-xl font-semibold">Verification reviews</h2>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  Review profile verification requests. Approving homes and programs gives them the verified badge.
                </p>
              </div>
              <Badge tone="warning">{pendingProfileVerificationCount} pending</Badge>
            </div>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4">Verification request</th>
                    <th className="py-3 pr-4">Organization</th>
                    <th className="py-3 pr-4">Submitted by</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Submitted</th>
                    <th className="py-3 pr-4">Review</th>
                  </tr>
                </thead>
                <tbody>
                  {applicationReviews.map((review) => {
                    const subjectName = review.profile?.programName || review.organization.name;

                    return (
                      <tr className="border-b border-border align-top last:border-0" key={review.id}>
                        <td className="py-4 pr-4">
                          {review.profile ? (
                            <Link className="font-semibold underline-offset-4 hover:underline" href={`/profiles/${review.profile.slug}?preview=1`}>
                              {subjectName}
                            </Link>
                          ) : (
                            <p className="font-semibold">{subjectName}</p>
                          )}
                          <p className="mt-1 text-xs text-muted-foreground">
                            {reviewSubjectLabel(review.subjectType)}
                            {review.profile ? ` · ${profileLabel(review.profile.type)}` : ""}
                          </p>
                          {review.profile ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {[review.profile.publicCity, review.profile.publicState].filter(Boolean).join(", ")}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-4 pr-4">
                          <p className="font-medium">{review.organization.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{organizationLabel(review.organization.type)}</p>
                        </td>
                        <td className="py-4 pr-4 text-muted-foreground">{review.submittedByEmail || review.organization.email || "Not set"}</td>
                        <td className="py-4 pr-4">
                          <Badge tone={statusTone(review.status)}>{formatValue(review.status)}</Badge>
                          {review.reviewedByUser ? (
                            <p className="mt-2 text-xs text-muted-foreground">By {review.reviewedByUser.email}</p>
                          ) : null}
                        </td>
                        <td className="py-4 pr-4 text-muted-foreground">
                          {formatDate(review.submittedAt)}
                          {review.reviewedAt ? <p className="mt-1 text-xs">Reviewed {formatDate(review.reviewedAt)}</p> : null}
                        </td>
                        <td className="py-4 pr-4">
                          {review.status === AdminReviewStatus.pending ? (
                            <form action={reviewOnboardingSubmission} className="grid gap-2">
                              <input name="reviewId" type="hidden" value={review.id} />
                              <textarea
                                className="min-h-16 rounded-md border border-border p-2 text-sm"
                                name="reviewerNotes"
                                placeholder="Optional notes"
                              />
                              <div className="flex flex-wrap gap-2">
                                <button
                                  className="focus-ring min-h-9 rounded-md border border-border bg-white px-3 text-sm font-semibold"
                                  name="decision"
                                  value="rejected"
                                >
                                  Reject
                                </button>
                                <button
                                  className="focus-ring min-h-9 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground"
                                  name="decision"
                                  value="approved"
                                >
                                  Approve
                                </button>
                              </div>
                            </form>
                          ) : (
                            <p className="max-w-xs text-sm text-muted-foreground">{review.reviewerNotes || "No notes added."}</p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!applicationReviews.length ? (
                <p className="ac-panel-card mt-4 p-4 text-sm text-muted-foreground">
                  No profile verification requests have been submitted yet.
                </p>
              ) : null}
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-3">
              <FileCheck2 className="text-primary" size={24} />
              <h2 className="text-xl font-semibold">Verification queue</h2>
            </div>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4">Profile</th>
                    <th className="py-3 pr-4">Document</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Expires</th>
                    <th className="py-3 pr-4">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {verificationDocuments.map((document) => (
                    <tr className="border-b border-border last:border-0" key={document.id}>
                      <td className="py-4 pr-4">
                        <Link className="font-semibold underline-offset-4 hover:underline" href={`/profiles/${document.profile.slug}?preview=1`}>
                          {document.profile.programName}
                        </Link>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {document.profile.organization.name}
                        </p>
                      </td>
                      <td className="py-4 pr-4">{document.documentType}</td>
                      <td className="py-4 pr-4">
                        <Badge tone={statusTone(document.status)}>{formatValue(document.status)}</Badge>
                      </td>
                      <td className="py-4 pr-4 text-muted-foreground">{formatDate(document.expiresAt)}</td>
                      <td className="py-4 pr-4 text-muted-foreground">{formatDate(document.submittedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!verificationDocuments.length ? (
                <p className="ac-panel-card mt-4 p-4 text-sm text-muted-foreground">
                  No verification documents have been submitted yet.
                </p>
              ) : null}
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-3">
              <Flag className="text-primary" size={24} />
              <h2 className="text-xl font-semibold">Flags</h2>
            </div>
            <div className="mt-4 grid gap-3">
              {flags.map((flag) => (
                <div className="ac-panel-card p-4 text-sm" key={flag.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{formatValue(flag.flagType)}</p>
                      <Link className="mt-1 block text-muted-foreground underline-offset-4 hover:underline" href={`/profiles/${flag.profile.slug}?preview=1`}>
                        {flag.profile.programName}
                      </Link>
                    </div>
                    <Badge tone={statusTone(flag.status)}>{formatValue(flag.status)}</Badge>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Reported {formatDate(flag.createdAt)}</p>
                </div>
              ))}
              {!flags.length ? <p className="text-sm text-muted-foreground">No flags yet.</p> : null}
            </div>
          </Card>
          </div>
        </div>
      ) : null}
    </main>
  );
}
