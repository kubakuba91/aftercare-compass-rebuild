import assert from "node:assert/strict";
import { test } from "node:test";
import { createReviewHandlers } from "../lib/carey/review";
import { createCareyHandlers, type CareyDependencies } from "../lib/carey/handlers";

const reviewKey = "review-test-key-0123456789abcdef0123456789";
const careyKey = "carey-test-key-0123456789abcdef0123456789";
const env = { AFTERCARE_REVIEW_SEARCH_API_KEY: reviewKey, AFTERCARE_REVIEW_SEARCH_EXPIRES_AT: "2099-01-01T00:00:00Z", CAREY_SEARCH_API_KEY: careyKey,
  CAREY_TRIAL_ACTIVE: "true", CAREY_TRIAL_STATE: "PA", CAREY_TRIAL_MAX_RESULTS: "5", CAREY_TRIAL_NO_EXPIRY: "true" };
const request = (query = "", key = reviewKey) => new Request(`https://example.com/api/integrations/review/listings${query}`, { headers: { Authorization: `Bearer ${key}` } });
const filters = { population: [], insurance: [], mat: [], amenity: [], levelOfCare: [] };

test("review access fails closed before any listing or filter reads", async () => {
  let reads = 0;
  const deps: CareyDependencies = { list: async () => { reads++; return []; }, find: async () => { reads++; return null; }, filters: async () => { reads++; return filters; } };
  for (const [config, token, status] of [
    [env, careyKey, 401], [env, "invalid", 401], [{ ...env, AFTERCARE_REVIEW_SEARCH_API_KEY: "" }, reviewKey, 503],
    [{ ...env, AFTERCARE_REVIEW_SEARCH_API_KEY: careyKey }, careyKey, 503],
    [{ ...env, AFTERCARE_REVIEW_SEARCH_EXPIRES_AT: "" }, reviewKey, 403],
    [{ ...env, AFTERCARE_REVIEW_SEARCH_EXPIRES_AT: "2000-01-01T00:00:00Z" }, reviewKey, 403]
  ] as const) {
    const api = createReviewHandlers(deps, config);
    assert.equal((await api.search(request("", token))).status, status);
    assert.equal((await api.filters(request("", token))).status, status);
    assert.equal((await api.detail(request("", token), "example")).status, status);
  }
  assert.equal(reads, 0);
});

test("review searches both types across states with publication filtering and bounded pagination", async () => {
  const predicates: string[] = [];
  const types: string[] = [];
  const deps: CareyDependencies = { list: async (where, take) => { predicates.push(JSON.stringify(where)); assert.ok(take <= 50); return []; }, find: async () => null, filters: async type => { types.push(type); return filters; } };
  const api = createReviewHandlers(deps, env);
  for (const type of ["sober_living", "continued_care"]) {
    const response = await api.search(request(`?type=${type}&state=NJ&limit=25`));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.appliedFilters.state, "NJ");
    assert.equal(body.pagination.limit, 25);
    assert.equal(body.trial, undefined);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.ok(predicates.at(-1)?.includes('"status":"published"'));
    assert.ok(predicates.at(-1)?.includes(`"type":"${type}"`));
    assert.equal((await api.filters(request(`?type=${type}`))).status, 200);
  }
  assert.deepEqual(types, ["sober_living", "sober_living", "continued_care", "continued_care"]);
  assert.equal((await api.search(request("?limit=26"))).status, 400);
  const carey = createCareyHandlers(deps, careyKey, env);
  assert.equal((await carey.search(request("?state=NJ", careyKey))).status, 400);
  assert.equal((await carey.search(request("?type=continued_care", careyKey))).status, 400);
  assert.equal((await carey.search(request("", reviewKey))).status, 401);
  const body = await (await carey.search(request("?limit=25", careyKey))).json();
  assert.equal(body.pagination.limit, 5);
  assert.equal(body.trial.state, "PA");
});
