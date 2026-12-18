import { reviewListingSelect, toReviewListing } from "./review-listing";
import { prisma } from "@/lib/prisma";
import { getActiveProfileOptionValues } from "@/lib/profile-options";
import { createReviewHandlers } from "./review";
import { createCareyHandlers, type CareyDependencies } from "./handlers";
import { careyListingSelect } from "./listing";

const dependencies: CareyDependencies = {
  list: (where, take) => prisma.aftercareProfile.findMany({ where, select: careyListingSelect, orderBy: { slug: "asc" }, take }),
  find: (slug) => prisma.aftercareProfile.findFirst({ where: { slug, status: "published" }, select: careyListingSelect }),
  filters: async (type) => {
    const values = await getActiveProfileOptionValues(type);
    return { population: values.populationServed, insurance: values.insuranceAccepted, mat: values.matAccepted,
      amenity: values.amenities, levelOfCare: values.levelsOfCare };
  }
};

export const careyHandlers = createCareyHandlers(dependencies);
export const reviewHandlers = createReviewHandlers({
  ...dependencies,
  list: (where, take) => prisma.aftercareProfile.findMany({ where, select: reviewListingSelect, orderBy: { slug: "asc" }, take }),
  find: (slug) => prisma.aftercareProfile.findFirst({ where: { slug, status: "published" }, select: reviewListingSelect }),
  serialize: toReviewListing
});
