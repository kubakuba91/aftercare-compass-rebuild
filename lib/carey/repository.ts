import { prisma } from "@/lib/prisma";
import { getActiveProfileOptionValues } from "@/lib/profile-options";
import { createCareyHandlers } from "./handlers";
import { careyListingSelect } from "./listing";

export const careyHandlers = createCareyHandlers({
  list: (where, take) => prisma.aftercareProfile.findMany({ where, select: careyListingSelect, orderBy: { slug: "asc" }, take }),
  find: (slug) => prisma.aftercareProfile.findFirst({ where: { slug, status: "published" }, select: careyListingSelect }),
  filters: async (type) => {
    const values = await getActiveProfileOptionValues(type);
    return { population: values.populationServed, insurance: values.insuranceAccepted, mat: values.matAccepted,
      amenity: values.amenities, levelOfCare: values.levelsOfCare };
  }
});
