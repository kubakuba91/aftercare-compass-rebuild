import { isMarciReviewPreview } from "@/lib/marci/config";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import {
  configuredAppHosts,
  dashboardAppOrigin,
  hasSeparateDashboardOrigin,
  publicAppOrigin
} from "@/lib/app-urls";
import { hasValidClerkRuntimeConfig } from "@/lib/clerk-config";

const dashboardSurfacePrefixes = [
  "/organization-access",
  "/dashboard",
  "/sign-in",
  "/sign-up",
  "/auth",
  "/onboarding",
  "/setup"
] as const;

const publicSurfacePrefixes = [
  "/organizations",
  "/search",
  "/profiles",
  "/privacy-policy",
  "/sms-opt-in",
  "/terms-of-service",
  "/claim-profile"
] as const;

function matchesPrefix(pathname: string, prefixes: readonly string[]) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function redirectToOrigin(req: NextRequest, origin: string, pathname = req.nextUrl.pathname) {
  const destination = new URL(`${pathname}${req.nextUrl.search}`, origin);
  return NextResponse.redirect(destination);
}

function requestHost(req: NextRequest) {
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return forwardedHost || req.headers.get("host") || req.nextUrl.host;
}

function canonicalSurfaceRedirect(req: NextRequest) {
  if (!hasSeparateDashboardOrigin()) {
    return null;
  }

  const { publicHost, dashboardHost } = configuredAppHosts();
  const host = requestHost(req);
  const pathname = req.nextUrl.pathname;

  if (host === publicHost && matchesPrefix(pathname, dashboardSurfacePrefixes)) {
    return redirectToOrigin(req, dashboardAppOrigin());
  }

  if (host === dashboardHost && pathname === "/") {
    return redirectToOrigin(req, dashboardAppOrigin(), "/dashboard");
  }

  if (host === dashboardHost && matchesPrefix(pathname, publicSurfacePrefixes)) {
    return redirectToOrigin(req, publicAppOrigin());
  }

  return null;
}

const isProtectedRoute = createRouteMatcher([
  "/auth/complete(.*)",
  "/organization-access(.*)",
  "/dashboard(.*)",
  "/onboarding/start(.*)",
  "/onboarding/aftercare(.*)",
  "/api/referrals(.*)",
  "/api/messages(.*)",
  "/api/profiles(.*)",
  "/api/admin(.*)"
]);

const authMiddleware = clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    const { userId, redirectToSignIn } = await auth();

    if (!userId) {
      if (req.nextUrl.pathname === "/organization-access") {
        const login = new URL("/sign-in", req.url);
        login.searchParams.set("redirect_url", req.nextUrl.pathname + req.nextUrl.search);
        return NextResponse.redirect(login);
      }
      if (req.nextUrl.pathname.startsWith("/onboarding/start")) {
        const signUpUrl = new URL("/sign-up", req.url);
        return NextResponse.redirect(signUpUrl);
      }

      return redirectToSignIn({ returnBackUrl: req.url });
    }
  }
}, {
  signInUrl: "/sign-in",
  signUpUrl: "/sign-up"
});

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  if (isMarciReviewPreview() && req.nextUrl.hostname === "dashboard.withpathos.com") {
    const path = req.nextUrl.pathname;
    if (path === "/" || path === "/review/search-insights") {
      const destination = new URL(req.url); destination.pathname = "/aftercare";
      return NextResponse.redirect(destination);
    }
    if (path === "/search") return NextResponse.redirect("https://aftercare-smart-search-review-client.vercel.app/search");
    if (path !== "/aftercare" && path !== "/api/search-tracking/access" && !path.startsWith("/_next/") && path !== "/favicon.ico") return new NextResponse(null, { status: 404 });
  }
  if (isMarciReviewPreview() && req.nextUrl.pathname.startsWith("/api/") && req.nextUrl.pathname !== "/api/marci/search" && !["/api/search-tracking/events", "/api/search-tracking/access"].includes(req.nextUrl.pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  const canonicalRedirect = canonicalSurfaceRedirect(req);

  if (canonicalRedirect) {
    return canonicalRedirect;
  }

  if (!hasValidClerkRuntimeConfig()) {
    const url = new URL(req.url);

    if (isProtectedRoute(req)) {
      url.pathname = "/setup";
      url.searchParams.set("missing", "clerk");
      return NextResponse.redirect(url);
    }

    return NextResponse.next();
  }

  return authMiddleware(req, event);
}

export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|gif|svg|ico|woff2?|ttf|map)).*)"]
};
