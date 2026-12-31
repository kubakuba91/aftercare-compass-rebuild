import test from "node:test";
import assert from "node:assert/strict";
import {
  hasMarciModelConfiguration,
  usesDirectOpenAI,
} from "../lib/marci/config";
import { interpretMarciSearch } from "../lib/marci/interpret";
import { emptySearch } from "../lib/marci/search";

test("both review passes use direct OpenAI with structured filters and storage disabled", async (t) => {
  const env = {
    VERCEL_ENV: "preview",
    MARCI_REVIEW_MODE: "true",
    VERCEL: "1",
    MARCI_SEARCH_MODEL: "openai/gpt-5.4-nano",
  };
  assert.equal(hasMarciModelConfiguration(env), false);
  assert.equal(usesDirectOpenAI({ VERCEL_ENV: "production" }), true);
  const original = process.env;
  process.env = {
    ...original,
    ...env,
    AFTERCARE_BASE_URL:
      "https://www.aftercarecompass.com/api/integrations/review",
    AFTERCARE_REVIEW_API_KEY: "fixture-".repeat(6),
    OPENAI_API_KEY: "fixture-only",
  };
  t.after(() => {
    process.env = original;
  });
  const criteria = {
    ...emptySearch(),
    type: "sober_living",
    location: "Lancaster, PA",
    population: ["Women"],
    amenity: ["Pet Friendly"],
  };
  const requests: { url: string; headers: Headers; body: string }[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      if (
        String(url).startsWith(
          "https://www.aftercarecompass.com/api/integrations/review/filters?",
        )
      ) {
        return Response.json({
          version: "1",
          filters: {
            population: ["Women"],
            amenity: ["Pet Friendly"],
            mat: ["Methadone"],
            insurance: ["Medicaid"],
            levelOfCare: [],
          },
        });
      }
      requests.push({
        url: String(url),
        headers: new Headers(init.headers),
        body: String(init.body),
      });
      return Response.json({
        id: "resp_test",
        object: "response",
        created_at: 1700000000,
        status: "completed",
        model: "gpt-5.4-nano",
        output: [
          {
            type: "message",
            role: "assistant",
            id: "msg_test",
            status: "completed",
            content: [
              {
                type: "output_text",
                text: JSON.stringify(criteria),
                annotations: [],
              },
            ],
          },
        ],
        usage: { input_tokens: 100, output_tokens: 40, total_tokens: 140 },
      });
    },
  );
  const parsed = await interpretMarciSearch(
    "Lancaster PA pet friendly for women",
  );
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.url, "https://api.openai.com/v1/responses");
    assert.equal(request.headers.get("authorization"), "Bearer fixture-only");
    const body = JSON.parse(request.body);
    assert.equal(body.store, false);
    assert.equal(body.model, "gpt-5.4-nano");
    assert.equal(body.text.format.type, "json_schema");
    assert.equal(body.text.format.strict, true);
    assert(!request.body.includes(process.env.AFTERCARE_REVIEW_API_KEY!));
  }
  assert.deepEqual(parsed, { mode: "marci", criteria });
});

test("model outage only falls back for complete known locations", async (t) => {
  const original = process.env;
  process.env = { ...original, VERCEL_ENV: "production", OPENAI_API_KEY: "", MARCI_SEARCH_MODEL: "openai/gpt-5.4-nano" };
  t.after(() => { process.env = original; });
  for (const type of ["sober_living", "continued_care"]) {
    for (const location of ["Philadelphia", "Philadelphia, PA", "Springfield", "New York, NY", "Maryland"]) {
      assert.deepEqual(await interpretMarciSearch(location, type), {
        mode: "structured", criteria: { ...emptySearch(), location }
      });
    }
    for (const input of ["Philadelphia women MAT accepted", "pet friendly Philadelphia, PA", "Lancaster, NY under $200", "Philadelphia, CA"]) {
      assert.equal((await interpretMarciSearch(input, type)).mode, "unavailable");
    }
  }
});
