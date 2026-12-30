import { submissionLimit } from "@/lib/submission-limit";
import { trackingReviewAllowed } from "@/lib/search-tracking/observation";
import { NextRequest, NextResponse } from "next/server";
import {
  constantEqual,
  reviewers,
  createInsightsSession,
  insightsCookie,
} from "@/lib/search-tracking/access";
export async function POST(request: NextRequest) {
  if (!trackingReviewAllowed()) return new NextResponse(null, { status: 404 });
  const origin = request.headers.get("origin");
  if (origin !== request.nextUrl.origin)
    return new NextResponse(null, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 2000)
    return new NextResponse(null, { status: 413 });
  const text = await request.text();
  if (text.length > 2000) return new NextResponse(null, { status: 413 });
  const form = new URLSearchParams(text);
  const logout = form.get("logout") === "1";
  const accounts = reviewers();
  if (!logout) {
    const limited = submissionLimit(request, "insights");
    if (limited) return limited;
    if (!accounts.length) return new NextResponse(null, { status: 503 });
  }
  const reviewer = accounts.find(([, code]) => constantEqual(form.get("code") || "", code));
  if (!logout && !reviewer)
    return NextResponse.redirect(
      new URL("/aftercare?access=denied", request.url),
      303,
    );
  if (!logout && reviewer) console.info("Search insights login", reviewer[0]);
  const response = NextResponse.redirect(
    new URL("/aftercare", request.url),
    303,
  );
  response.cookies.set(
    insightsCookie,
    logout || !reviewer ? "" : createInsightsSession(reviewer[1]),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: logout ? 0 : 8 * 3600,
    },
  );
  response.headers.set("cache-control", "no-store");
  return response;
}
