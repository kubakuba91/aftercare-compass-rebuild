import { trackingReviewAllowed } from "@/lib/search-tracking/observation";
import { NextRequest, NextResponse } from "next/server";
import {
  constantEqual,
  createInsightsSession,
  insightsCookie,
} from "@/lib/search-tracking/access";
export async function POST(request: NextRequest) {
  if (!trackingReviewAllowed()) return new NextResponse(null, { status: 404 });
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host"))
    return new NextResponse(null, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 2000)
    return new NextResponse(null, { status: 413 });
  const secret = process.env.PATHOS_INSIGHTS_ACCESS_CODE;
  if (!secret || secret.length < 32)
    return new NextResponse(null, { status: 503 });
  const text = await request.text();
  if (text.length > 2000) return new NextResponse(null, { status: 413 });
  const form = new URLSearchParams(text);
  const logout = form.get("logout") === "1";
  if (!logout && !constantEqual(form.get("code") || "", secret))
    return NextResponse.redirect(
      new URL("/aftercare?access=denied", request.url),
      303,
    );
  const response = NextResponse.redirect(
    new URL("/aftercare", request.url),
    303,
  );
  response.cookies.set(
    insightsCookie,
    logout ? "" : createInsightsSession(secret),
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
