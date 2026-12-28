import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { persistEvents } from "../src/storage.ts";
import { ingestSchema } from "../src/runtime.ts";
import type { SearchObservation } from "../src/contract.ts";
const allowed =
  process.env.PATHOS_TEST_NEW_STORE === "store_5gy6MRcdaDP3HSGy" &&
  Boolean(process.env.PATHOS_TEST_DATABASE_URL);
test(
  "isolated durable PathOS store: concurrent retries, rollback, restore, permissions and retention",
  { skip: !allowed },
  async () => {
    neonConfig.webSocketConstructor = globalThis.WebSocket;
    const pool = new Pool({
      connectionString: process.env.PATHOS_TEST_DATABASE_URL,
      max: 4,
      connectionTimeoutMillis: 15000,
    });
    const journeyId = randomUUID(),
      expired = randomUUID();
    const attemptId = randomUUID();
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
    const input = ingestSchema.parse({
      journeyId,
      events: [
        {
          eventId: randomUUID(),
          attemptId,
          action: "search_submitted",
          observation,
        },
        {
          eventId: randomUUID(),
          attemptId,
          action: "results_viewed",
          observation,
        },
      ],
    });
    const secret = "synthetic-durable-secret-00000000000000000000";
    try {
      const results = await Promise.all([
        persistEvents(pool, secret, input),
        persistEvents(pool, secret, input),
      ]);
      assert.equal(results[0].momentId, results[1].momentId);
      const stored = await pool.query(
        "SELECT report FROM search_moments WHERE journey_id=$1",
        [journeyId],
      );
      assert.equal(stored.rows[0].report.events.length, 2);
      await assert.rejects(() =>
        persistEvents(pool, secret, {
          ...input,
          events: [{ ...input.events[0], action: "search_refined" }],
        }),
      );
      const newEvent = {
        ...input.events[0],
        eventId: randomUUID(),
        action: "search_refined" as const,
      };
      await assert.rejects(() =>
        persistEvents(pool, secret, {
          ...input,
          events: [
            newEvent,
            {
              ...newEvent,
              eventId: randomUUID(),
              action: "contact_clicked",
              listing: "not-shown",
            },
          ],
        }),
      );
      const unchanged = await pool.query(
        "SELECT report FROM search_moments WHERE journey_id=$1",
        [journeyId],
      );
      assert.equal(unchanged.rows[0].report.events.length, 2);
      await persistEvents(pool, secret, {
        ...input,
        events: [
          { ...newEvent, action: "contact_clicked", listing: "synthetic-home" },
        ],
      });
      const restored = await pool.query(
        "SELECT report FROM search_moments WHERE journey_id=$1",
        [journeyId],
      );
      assert.equal(restored.rows[0].report.events.length, 3);
      await assert.rejects(
        () => pool.query("CREATE TABLE pathos_permission_probe (id int)"),
        (error: { code?: string }) => error.code === "42501",
      );
      await pool.query(
        "INSERT INTO search_moments (journey_id,created_at,updated_at) VALUES ($1,now()-interval '8 days',now())",
        [expired],
      );
      await persistEvents(pool, secret, input);
      const old = await pool.query(
        "SELECT journey_id FROM search_moments WHERE journey_id=$1",
        [expired],
      );
      assert.equal(old.rows.length, 0);
      const recent = await pool.query(
        "SELECT journey_id FROM search_moments WHERE journey_id=$1",
        [journeyId],
      );
      assert.equal(recent.rows.length, 1);
    } finally {
      await pool.query(
        "DELETE FROM search_moments WHERE journey_id=ANY($1::uuid[])",
        [[journeyId, expired]],
      );
      await pool.end();
    }
  },
);
