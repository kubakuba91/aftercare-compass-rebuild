// Run only after permission for the separate tracking store/testing scope.
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  openEngine,
  appendEvents,
  digest,
  ingestSchema,
} from "../src/runtime.ts";
import type { SearchObservation } from "../src/contract.ts";
const secret = "synthetic-engine-test-credential-0000000000000000";
const observation: SearchObservation = {
  version: 1,
  fingerprint: "a".repeat(64),
  page: "b".repeat(64),
  criteria: {
    type: "sober_living",
    state: "PA",
    city: "",
    population: ["Men"],
    mat: [],
    matAny: false,
    insurance: [],
    insuranceAny: false,
    amenity: [],
    levelOfCare: [],
    maxPrice: null,
    availability: false,
    namedProgram: false,
  },
  resultCount: 1,
  moreResults: false,
  error: "none",
  listings: ["synthetic-home"],
  expires: Math.floor(Date.now() / 1000) + 3600,
};
test("vendor files retain the pinned upstream hashes", () => {
  const root = resolve(import.meta.dirname, "..");
  const manifest = JSON.parse(
    readFileSync(resolve(root, "UPSTREAM.json"), "utf8"),
  );
  for (const [name, expected] of Object.entries(manifest.sha256))
    assert.equal(
      createHash("sha256")
        .update(readFileSync(resolve(root, "vendor", name)))
        .digest("hex"),
      expected,
    );
});
test("actual PathOS Start and journal ingestion, retries, digests and listing binding", () => {
  const engine = openEngine(":memory:", secret);
  try {
    const attemptId = randomUUID();
    const input = ingestSchema.parse({
      journeyId: randomUUID(),
      events: [
        {
          eventId: randomUUID(),
          attemptId,
          action: "results_viewed",
          observation,
        },
      ],
    });
    const report = appendEvents(engine, secret, input);
    assert.equal(report.events.length, 1);
    const journal = engine.store.allEvents(report.momentId);
    assert.equal(journal[0].eventType, "moment.started");
    assert.equal(journal[1].eventType, "agent.observation_recorded");
    assert.equal(
      JSON.parse((journal[1].payload as { observation: string }).observation)
        .digest,
      digest(input.events[0]),
    );
    const retried = appendEvents(engine, secret, input, report);
    assert.equal(retried.events.length, 1);
    assert.equal(engine.store.allEvents(report.momentId).length, 2);
    assert.throws(() =>
      appendEvents(
        engine,
        secret,
        {
          ...input,
          events: [{ ...input.events[0], action: "search_refined" }],
        },
        report,
      ),
    );
    assert.throws(() =>
      appendEvents(
        engine,
        secret,
        {
          ...input,
          events: [
            {
              ...input.events[0],
              eventId: randomUUID(),
              action: "contact_clicked",
              listing: "not-shown",
            },
          ],
        },
        report,
      ),
    );
    const contacted = appendEvents(
      engine,
      secret,
      {
        ...input,
        events: [
          {
            ...input.events[0],
            eventId: randomUUID(),
            action: "contact_clicked",
            listing: "synthetic-home",
          },
        ],
      },
      report,
    );
    assert.equal(contacted.events.length, 2);
    assert.equal(engine.store.getMoment(report.momentId)?.status, "active");
  } finally {
    engine.store.close();
  }
});
