import { z } from "zod";

export const actions = [
  "search_submitted",
  "search_refined",
  "results_viewed",
  "profile_opened",
  "call_clicked",
  "contact_clicked",
] as const;
export const criteriaSchema = z
  .object({
    type: z.enum(["sober_living", "continued_care"]),
    state: z.string().max(2),
    city: z.string().max(80),
    population: z.array(z.string().max(100)).max(10),
    mat: z.array(z.string().max(150)).max(10),
    matAny: z.boolean(),
    insurance: z.array(z.string().max(150)).max(10),
    insuranceAny: z.boolean(),
    amenity: z.array(z.string().max(150)).max(10),
    levelOfCare: z.array(z.string().max(180)).max(10),
    maxPrice: z.number().int().min(0).max(100000).nullable(),
    availability: z.boolean(),
    namedProgram: z.boolean(),
  })
  .strict();
export type SearchCriteria = z.infer<typeof criteriaSchema>;
export const observationSchema = z
  .object({
    version: z.literal(1),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    page: z.string().regex(/^[a-f0-9]{64}$/),
    criteria: criteriaSchema,
    resultCount: z.number().int().min(0).max(25).nullable(),
    moreResults: z.boolean(),
    error: z.enum(["none", "interpretation", "clarification", "listings"]),
    listings: z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/)).max(25),
    expires: z.number().int(),
  })
  .strict();
export type SearchObservation = z.infer<typeof observationSchema>;
export const browserEventSchema = z
  .object({
    eventId: z.string().uuid(),
    attemptId: z.string().uuid(),
    action: z.enum(actions),
    observation: z.string().min(10).max(16000),
    listing: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,200}$/)
      .optional(),
  })
  .strict();
export const browserBatchSchema = z
  .object({
    journeyId: z.string().uuid(),
    events: z.array(browserEventSchema).min(1).max(20),
  })
  .strict();
export type TrackingEvent = {
  eventId: string;
  attemptId: string;
  action: (typeof actions)[number];
  observation: SearchObservation;
  listing?: string;
};
export type Journey = {
  journeyId: string;
  momentId: string;
  startedAt: string;
  updatedAt: string;
  events: Array<TrackingEvent & { recordedAt: string }>;
};
export type InsightsResponse = {
  journeys: Journey[];
  truncated: boolean;
  since: string;
  retentionDays: number;
};
