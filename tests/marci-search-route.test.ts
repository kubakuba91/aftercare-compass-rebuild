import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { createSearchPostHandler } from "../lib/marci/post-handler";
import { emptySearch } from "../lib/marci/search";
async function main() {
  const saved = process.env.MARCI_SEARCH_ENABLED;
  process.env.MARCI_SEARCH_ENABLED = "true";
  let received = "";
  const POST = createSearchPostHandler(async input => { received = input; return { mode: "marci", criteria: { ...emptySearch(), location: "Philadelphia, PA", insuranceAny: true } }; });
  const request = (q: string, origin = "http://localhost:3100") => new NextRequest("http://localhost:3100/api/marci/search", { method: "POST", headers: { origin, host: "localhost:3100" }, body: new URLSearchParams({ q, type: "sober_living", amenity: "Parking" }) });
  try {
    const response = await POST(request("Any wording supplied by the user"));
    assert.equal(received, "Any wording supplied by the user"); assert.equal(response.status, 303);
    const params = new URL(response.headers.get("location")!).searchParams;
    assert.equal(params.get("q"), "Philadelphia, PA"); assert.equal(params.get("insuranceAny"), "yes");
    assert.equal(params.get("amenity"), "Parking"); assert.equal(params.get("marciMode"), "marci");
    await POST(request("methadone treatment in Gwynn Oak, MD"));
    assert.equal(received, "methadone treatment in Gwynn Oak, MD");
    const unavailable = createSearchPostHandler(async () => ({ mode: "unavailable" }));
    const manual = new URL((await unavailable(request(""))).headers.get("location")!).searchParams;
    assert.equal(manual.get("q"), ""); assert.equal(manual.get("marciMode"), "structured");
    assert.equal(manual.has("marciNotice"), false); assert.equal(manual.get("amenity"), "Parking");
    const failed = new URL((await unavailable(request("original request"))).headers.get("location")!).searchParams;
    assert.equal(failed.get("q"), "original request"); assert.equal(failed.get("marciNotice"), "unavailable");
    assert.equal((await POST(request("a".repeat(501)))).status, 400);
    assert.equal((await POST(request("query", "https://unrelated.example"))).status, 403);
  } finally { if (saved === undefined) delete process.env.MARCI_SEARCH_ENABLED; else process.env.MARCI_SEARCH_ENABLED = saved; }
  console.log("Search route delegation, canonical redirect, filter preservation, failure handling, limits and origin checks passed.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
