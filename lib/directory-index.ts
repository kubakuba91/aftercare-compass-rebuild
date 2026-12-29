import { cache } from "react";
import { prisma } from "./prisma";
import { publicDirectory } from "./public-organizations";

export const affiliationSelect = {
  id: true,
  name: true,
  type: true,
  directory: {
    select: {
      published: true,
      displayName: true,
      slug: true,
      description: true,
      website: true,
      logo: true,
    },
  },
  _count: { select: { profiles: { where: { status: "published" } } } },
} as const;

// Only fetch organizations eligible for an automatic page or an explicit publication.
export const directoryIndex = cache(async () => {
  const groups = await prisma.aftercareProfile.groupBy({
    by: ["orgId"],
    where: { status: "published" },
    having: { orgId: { _count: { gte: 2 } } },
  });
  const providers = await prisma.organization.findMany({
    where: {
      OR: [
        { id: { in: groups.map((g) => g.orgId) } },
        { directory: { is: { published: true } } },
      ],
    },
    select: affiliationSelect,
  });
  return providers.flatMap((org) => {
    const page = publicDirectory(org);
    return page ? [{ ...page, orgId: org.id }] : [];
  });
});
