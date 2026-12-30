import assert from "node:assert/strict";
import { getExpectedTwilioSignature } from "twilio";
import { verifiedSms } from "../lib/twilio-request";
import { submissionLimit } from "../lib/submission-limit";
import { reviewers, createInsightsSession, validInsightsSession } from "../lib/search-tracking/access";
import test from "node:test";

test("SMS requires a valid signature over the configured URL and all fields", async () => {
  const url = "https://example.org/api/sms/twilio";
  const token = "test-only";
  process.env.TWILIO_SMS_WEBHOOK_URL = url;
  process.env.TWILIO_AUTH_TOKEN = token;
  const data = { From: "+15555555555", Body: "unchanged" };
  const sig = getExpectedTwilioSignature(token, url, data);
  const request = (signature: string, body = new URLSearchParams(data)) =>
    new Request(url, { method: "POST", headers: { "X-Twilio-Signature": signature }, body });
  assert.equal((await verifiedSms(request(sig)))?.get("Body"), data.Body);
  assert.equal(await verifiedSms(request("")), null);
  assert.equal(await verifiedSms(request(sig, new URLSearchParams({...data, Body: "changed"}))), null);
  const duplicate = new URLSearchParams(data);
  duplicate.append("From", data.From);
  assert.equal(await verifiedSms(request(sig, duplicate)), null);
  delete process.env.TWILIO_AUTH_TOKEN;
  assert.equal(await verifiedSms(request(sig)), null);
});

test("submission limits reset and are separate by route and address", () => {
  process.env.VERCEL = "1";
  const req = (ip: string) => new Request("https://example.org", { headers: { "x-vercel-forwarded-for": ip } });
  const a = req("192.0.2.1");
  for (let i=0;i<10;i++) assert.equal(submissionLimit(a,"contact",0), undefined);
  assert.equal(submissionLimit(a,"contact",1)?.status,429);
  assert.equal(submissionLimit(a,"leads",1), undefined);
  assert.equal(submissionLimit(req("192.0.2.2"),"contact",1), undefined);
  assert.equal(submissionLimit(a,"contact",60000), undefined);
});

test("reviewer removal revokes existing sessions and duplicate codes fail closed", () => {
  const a = "a".repeat(40), b = "b".repeat(40);
  const session = createInsightsSession(a);
  const allowed = () => reviewers().some(([,code]) => validInsightsSession(session,code));
  process.env.PATHOS_INSIGHTS_REVIEWERS = JSON.stringify({alice:a,bob:b});
  assert.ok(allowed());
  process.env.PATHOS_INSIGHTS_REVIEWERS = JSON.stringify({bob:b});
  assert.ok(!allowed());
  process.env.PATHOS_INSIGHTS_REVIEWERS = JSON.stringify({alice:a,bob:a});
  assert.ok(!allowed());
});

test("preview retains noindex alongside production header protections", async () => {
  const { default: config } = await import("../next.config");
  process.env.VERCEL_ENV = "preview";
  process.env.MARCI_REVIEW_MODE = "true";
  const headers = async () => Object.fromEntries((await config.headers!())[0].headers.map(h => [h.key, h.value]));
  assert.equal((await headers())["X-Robots-Tag"], "noindex, nofollow");
  process.env.VERCEL_ENV = "production";
  const live = await headers();
  assert.equal(live["X-Robots-Tag"], undefined);
  assert.equal(live["X-Content-Type-Options"], "nosniff");
  assert.match(live["Content-Security-Policy"], /frame-ancestors 'self'/);
});
