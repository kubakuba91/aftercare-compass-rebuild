import { NextRequest, NextResponse } from "next/server";
import { browserBatchSchema } from "@/lib/search-tracking/contract";
import {
  trackingConfigured,
  verifyObservation,
} from "@/lib/search-tracking/observation";
import { recordSearchEvents } from "@/lib/search-tracking/client";
export async function POST(request: NextRequest) {
  if (!trackingConfigured()) return new NextResponse(null, { status: 404 });
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host"))
    return new NextResponse(null, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 64000)
    return new NextResponse(null, { status: 413 });
  let value;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text) > 64000)
      return new NextResponse(null, { status: 413 });
    const batch = browserBatchSchema.parse(JSON.parse(text));
    const events = batch.events.map(({ observation: token, ...event }) => {
      const observation = verifyObservation(token);
      if (event.listing && !observation.listings.includes(event.listing))
        throw Error();
      if (
        ["profile_opened", "call_clicked", "contact_clicked"].includes(
          event.action,
        ) !== Boolean(event.listing)
      )
        throw Error();
      return { ...event, observation };
    });
    value = { journeyId: batch.journeyId, events };
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  try {
    await recordSearchEvents(value.journeyId, value.events);
    return NextResponse.json(
      { recorded: true },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { recorded: false },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
