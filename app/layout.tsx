import { FocusModality } from "@/components/focus-modality";
import { isMarciReviewPreview } from "@/lib/marci/config";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { GoogleAnalytics } from "@next/third-parties/google";
import { SiteFooter } from "@/components/site-footer";
import { dashboardAppUrl } from "@/lib/app-urls";
import { hasValidClerkPublishableKey } from "@/lib/clerk-config";
import { homeDescription } from "@/lib/home-seo";
import { publicSeoOrigin } from "@/lib/profile-seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(publicSeoOrigin()),
  verification: {
    google: "G5JYY2bbpf1I0BcKd1w7Zzb-kqq0BmwQlozyui58cMw",
    other: { "msvalidate.01": "9016194C0D3DE7410C649C4AFA56FB47" }
  },
  title: "Aftercare Compass",
  description: homeDescription,
  applicationName: "Aftercare Compass",
  openGraph: { type: "website", siteName: "Aftercare Compass", locale: "en_US" },
  twitter: { card: "summary_large_image" },
  icons: {
    icon: [
      {
        url: "/brand/ac-favicon.png",
        type: "image/png",
        sizes: "512x512"
      }
    ],
    apple: [
      {
        url: "/brand/ac-favicon.png",
        type: "image/png",
        sizes: "512x512"
      }
    ]
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  const body = (
    <html lang="en">
      <body>
        <FocusModality />
        <div className="site-content">
          {children}
        </div>
        <SiteFooter />
      </body>
      {isMarciReviewPreview() ? null : <GoogleAnalytics gaId="G-1P0VZM0HZZ" />}
    </html>
  );

  if (!hasValidClerkPublishableKey()) {
    return body;
  }

  return (
    <ClerkProvider
      publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY}
      signInForceRedirectUrl={dashboardAppUrl("/auth/complete")}
      signInFallbackRedirectUrl={dashboardAppUrl("/auth/complete")}
      signUpForceRedirectUrl={dashboardAppUrl("/auth/complete")}
      signUpFallbackRedirectUrl={dashboardAppUrl("/auth/complete")}
    >
      {body}
    </ClerkProvider>
  );
}
