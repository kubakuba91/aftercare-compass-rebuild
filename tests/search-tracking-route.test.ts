import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "../app/api/search-tracking/events/route";
import {
  makeObservation,
  signObservation,
} from "../lib/search-tracking/observation";
async function main() {
  const before = { ...process.env };
  const original = globalThis.fetch;
  Object.assign(process.env, {
    MARCI_REVIEW_MODE: "true",
    PATHOS_SEARCH_URL: "https://pathos.example",
    PATHOS_SEARCH_WRITE_KEY: "w".repeat(40),
    PATHOS_SEARCH_SIGNING_KEY: "s".repeat(40),
  });
  const observation = makeObservation(
    { q: "Philadelphia, PA" },
    undefined,
    [{ slug: "shown-home" }],
    false,
    undefined,
  );
  const token = signObservation(observation);
  let calls = 0;
  let body = "";
  globalThis.fetch = async (_url, init) => {
    calls++;
    body = String(init?.body);
    return Response.json({ recorded: true });
  };
  const base = {
    journeyId: randomUUID(),
    events: [
      {
        eventId: randomUUID(),
        attemptId: randomUUID(),
        action: "contact_clicked",
        observation: token,
        listing: "shown-home",
      },
    ],
  };
  const request = (value: unknown, origin = "https://review.example") =>
    new NextRequest("https://review.example/api/search-tracking/events", {
      method: "POST",
      headers: {
        origin,
        host: "review.example",
        "content-type": "application/json",
      },
      body: JSON.stringify(value),
    });
  try {
    assert.equal(
      (await POST(request(base, "https://foreign.example"))).status,
      403,
    );
    assert.equal(calls, 0);
    assert.equal(
      (await POST(request({ ...base, rawQuery: "Do not store this" }))).status,
      400,
    );
    assert.equal(
      (
        await POST(
          request({
            ...base,
            events: [{ ...base.events[0], listing: "not-shown" }],
          }),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await POST(
          request({
            ...base,
            events: [{ ...base.events[0], observation: token + "bad" }],
          }),
        )
      ).status,
      400,
    );
    assert.equal(calls, 0);
    assert.equal((await POST(request(base))).status, 200);
    assert.equal(calls, 1);
    assert.ok(!body.includes(token));
    assert.equal(JSON.parse(body).events[0].observation.resultCount, 1);
    globalThis.fetch = async () => {
      throw Error("private upstream details");
    };
    const failed = await POST(request(base));
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).recorded, false);
    process.env.MARCI_REVIEW_MODE = "false";
    assert.equal((await POST(request(base))).status, 404);
  } finally {
    globalThis.fetch = original;
    for (const key of Object.keys(process.env))
      if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
  }
  console.log(
    "Tracking ingestion passed: origin and schema checks, signed results, shown-listing binding, server-only credentials, upstream failure and configuration gate.",
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
