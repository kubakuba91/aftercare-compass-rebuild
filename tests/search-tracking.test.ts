import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  makeObservation,
  signObservation,
  verifyObservation,
} from "../lib/search-tracking/observation";
import {
  browserBatchSchema,
  type Journey,
} from "../lib/search-tracking/contract";
import { searchReport } from "../lib/search-tracking/report";
import {
  createInsightsSession,
  validInsightsSession,
} from "../lib/search-tracking/access";
const secret = "x".repeat(40);
const filters = {
  population: ["Men"],
  mat: [],
  insurance: [],
  amenity: ["Pet Friendly"],
  levelOfCare: [],
};
const observation = makeObservation(
  {
    q: "Reading, PA",
    population: "Men",
    amenity: ["Pet Friendly", "Invented"],
    searchKeywords: "Private name",
    maxPrice: "200",
  },
  filters,
  [{ slug: "home-a" }],
  false,
  undefined,
);
assert.deepEqual(observation.criteria.amenity, ["Pet Friendly"]);
assert.equal(observation.criteria.namedProgram, true);
assert.ok(!JSON.stringify(observation).includes("Private name"));
assert.ok(!JSON.stringify(observation).includes("Reading, PA"));
const token = signObservation(observation, secret);
assert.deepEqual(verifyObservation(token, secret), observation);
assert.throws(() => verifyObservation(token + "bad", secret));
assert.throws(() => verifyObservation(token, secret, Date.now() + 7200000));
assert.equal(
  browserBatchSchema.safeParse({
    journeyId: randomUUID(),
    events: [],
    rawQuery: "sensitive text",
  }).success,
  false,
);
const now = Date.now();
const old = new Date(now - 3600000).toISOString();
function journey(
  events: Partial<Journey["events"][number]>[],
  recent = false,
): Journey {
  const attemptId = randomUUID();
  return {
    journeyId: randomUUID(),
    momentId: randomUUID(),
    startedAt: old,
    updatedAt: recent ? new Date(now).toISOString() : old,
    events: events.map((event) => ({
      eventId: randomUUID(),
      attemptId,
      action: "results_viewed",
      observation,
      recordedAt: old,
      ...event,
    })),
  };
}
const first = journey([
  { action: "search_submitted" },
  { action: "results_viewed" },
  { action: "results_viewed" },
  { action: "contact_clicked", listing: "home-a" },
]);
const empty = journey([
  {
    observation: {
      ...observation,
      resultCount: 0,
      listings: [],
      moreResults: false,
    },
  },
]);
const error = journey([
  {
    observation: {
      ...observation,
      resultCount: null,
      error: "interpretation",
      listings: [],
    },
  },
]);
const active = journey([{}], true);
const boundedPage = journey([
  {
    observation: {
      ...observation,
      resultCount: 0,
      listings: [],
      moreResults: true,
    },
  },
]);
const report = searchReport([first, empty, error, active, boundedPage], now);
assert.equal(report.counts.journeys, 5);
assert.equal(report.counts.contact, 1);
assert.equal(report.counts.profile, 0);
assert.equal(report.counts.zeroResults, 1);
assert.equal(report.counts.failures, 1);
assert.equal(report.counts.active, 1);
assert.equal(report.counts.attempts, 5);
assert.equal(report.dropoffs["Before results"], 1);
assert.equal(report.dropoffs["No matching listings"], 1);
assert.equal(
  report.demand.reduce((n, row) => n + row.attempts, 0),
  4,
);
const session = createInsightsSession(secret, now);
assert.ok(validInsightsSession(session, secret, now));
assert.ok(!validInsightsSession(session, "y".repeat(40), now));
assert.ok(!validInsightsSession(session, secret, now + 9 * 3600000));
console.log(
  "Tracking contract, signed observations, privacy, unique-attempt counts, errors, bounded empty pages, inactivity and private dashboard access passed.",
);

const refinedFailure = journey([
  { action: "results_viewed" },
  { action: "search_refined", attemptId: "next-attempt" },
  {
    action: "results_viewed",
    attemptId: "next-attempt",
    observation: {
      ...observation,
      resultCount: null,
      listings: [],
      error: "interpretation",
    },
  },
]);
const lastAttemptReport = searchReport([refinedFailure], now);
assert.equal(lastAttemptReport.counts.results, 1);
assert.equal(lastAttemptReport.dropoffs["Before results"], 1);
