import { createHash, createHmac } from "node:crypto";
import { resolve } from "node:path";
import { IdentityStore } from "../vendor/identity.ts";
import { Authority, loadSeedManifest } from "../vendor/config.ts";
import { Engine } from "../vendor/engine.ts";
import { Store } from "../vendor/store.ts";
import { canonicalJson } from "../vendor/json.ts";
import { z } from "zod";
import {
  actions,
  observationSchema,
  type Journey,
  type TrackingEvent,
} from "./contract.ts";
const eventSchema = z
  .object({
    eventId: z.string().uuid(),
    attemptId: z.string().uuid(),
    action: z.enum(actions),
    observation: observationSchema,
    listing: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,200}$/)
      .optional(),
  })
  .strict();
export const ingestSchema = z
  .object({
    journeyId: z.string().uuid(),
    events: z.array(eventSchema).min(1).max(20),
  })
  .strict();
export const digest = (event: TrackingEvent) =>
  createHash("sha256")
    .update(canonicalJson(event as never))
    .digest("hex");
export function credentials(secret: string) {
  return Object.fromEntries(
    ["gateway", "adapter", "owner"].map((role) => [
      role,
      createHmac("sha256", secret)
        .update(`aftercare-search:${role}`)
        .digest("hex"),
    ]),
  ) as Record<"gateway" | "adapter" | "owner", string>;
}
export function openEngine(path: string, secret: string) {
  const keys = credentials(secret);
  const identity = new IdentityStore(
    (["entry_gateway", "agent_adapter", "owner"] as const).map((role, i) => ({
      principalId: [
        "aftercare-gateway",
        "aftercare-adapter",
        "aftercare-owner",
      ][i],
      organizationId: "aftercare-search",
      role,
      enabled: true,
      credentialSha256: createHash("sha256")
        .update([keys.gateway, keys.adapter, keys.owner][i])
        .digest("hex"),
      credentialLength: 64,
    })),
  );
  const authority = new Authority([
    loadSeedManifest(
      resolve(import.meta.dirname, "../seeds/manifest.json"),
      identity,
    ),
  ]);
  const store = new Store(path);
  try {
    return new Engine({ store, authority, identity });
  } catch (error) {
    store.close();
    throw error;
  }
}
function call(engine: Engine, key: string, url: string, body: unknown) {
  const result = engine.handle({
    method: "POST",
    url,
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: Buffer.from(JSON.stringify(body)),
  });
  if (result.status >= 400) throw Error("PathOS operation rejected");
  return JSON.parse(result.body);
}
export function appendEvents(
  engine: Engine,
  secret: string,
  input: z.infer<typeof ingestSchema>,
  previous?: Journey,
  now = new Date().toISOString(),
): Journey {
  const keys = credentials(secret);
  const started = call(engine, keys.gateway, "/v1/moments", {
    definitionId: "aftercare.search",
    trigger: {
      kind: "search_opened",
      statement:
        "An anonymous Aftercare search journey opened. No identity, consent, contact delivery or placement is asserted.",
    },
    idempotencyKey: `search:${input.journeyId}`,
  });
  const momentId = started.moment.momentId;
  engine.grantEngagement("aftercare-adapter", momentId);
  const report: Journey = previous
    ? structuredClone(previous)
    : {
        journeyId: input.journeyId,
        momentId,
        startedAt: now,
        updatedAt: now,
        events: [],
      };
  if (report.momentId !== momentId || report.journeyId !== input.journeyId)
    throw Error("Moment mismatch");
  for (const event of input.events) {
    const prior = report.events.find((e) => e.eventId === event.eventId);
    if (prior) {
      const { recordedAt, ...original } = prior;
      if (digest(original) !== digest(event)) throw Error("Event conflict");
      continue;
    }
    if (report.events.length >= 500) throw Error("Journey event limit");
    if (event.listing && !event.observation.listings.includes(event.listing))
      throw Error("Listing not shown");
    if (
      ["call_clicked", "contact_clicked", "profile_opened"].includes(
        event.action,
      ) !== Boolean(event.listing)
    )
      throw Error("Invalid contact event");
    const record = call(
      engine,
      keys.adapter,
      `/v1/moments/${momentId}/events`,
      {
        eventType: "agent.observation_recorded",
        payload: {
          kind: "interpretation",
          observation: JSON.stringify({
            schema: "aftercare.search.v1",
            eventId: event.eventId,
            attemptId: event.attemptId,
            action: event.action,
            digest: digest(event),
            resultCount:
              event.action === "results_viewed"
                ? event.observation.resultCount
                : null,
            error: event.observation.error,
            source: "aftercare_browser_observation",
            externalOutcomeVerified: false,
          }),
          evidenceRefs: [],
        },
        idempotencyKey: event.eventId,
      },
    );
    report.events.push({ ...event, recordedAt: record.event.recordedAt });
    report.updatedAt = record.event.recordedAt;
  }
  return report;
}
