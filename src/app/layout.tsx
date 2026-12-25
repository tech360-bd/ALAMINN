import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";
import { ThemeProvider } from "next-themes";
import { RegisterSW } from "@/components/site/pwa/register-sw";
import { resolveSiteUrl } from "@/lib/site-url";

// ─── Self-hosted fonts (OFL-licensed, committed in src/fonts) ──────
// Switched from `next/font/google` to `next/font/local` so builds are
// deterministic and never require network access to fonts.googleapis.com
// (Google blocks/limits in some CI and regional networks). Same families,
// weights, CSS variables and preload strategy as before.
const inter = localFont({
  src: "../fonts/inter-latin-wght-normal.woff2",
  variable: "--font-inter",
  // Inter variable font — full 100–900 weight axis.
  weight: "100 900",
  display: "swap",
  // Only one font may be preloaded — Manrope (display) is the most
  // LCP-critical, so the body + serif fonts skip preload to avoid
  // competing requests.
  preload: false,
});

const manrope = localFont({
  src: "../fonts/manrope-latin-wght-normal.woff2",
  variable: "--font-manrope",
  // Manrope variable font — 200–800 axis; the UI uses 400–800.
  weight: "200 800",
  display: "swap",
  // Manrope is the display font used in the hero headline (the LCP
  // candidate) — preload it for the fastest first paint.
  preload: true,
});

const dmSerif = localFont({
  src: "../fonts/dm-serif-display-latin-400-normal.woff2",
  variable: "--font-dm-serif",
  weight: "400",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  // Canonical origin from the validated environment configuration
  // (NEXT_PUBLIC_SITE_URL, production default https://alaminn.info) — never
  // derived from request headers.
  metadataBase: new URL(resolveSiteUrl()),
  title: {
    default: "Al Aminn — Executive Operations, Growth & AI Systems",
    template: "%s · Al Aminn",
  },
  description:
    "Al Aminn transforms strategy into scalable operations, growth and intelligent systems — across sales, education, AI automation and CRM.",
  keywords: [
    "Al Aminn",
    "Alaminn",
    "executive operations",
    "sales strategy",
    "international education",
    "university partnerships",
    "Bangladesh market",
    "AI automation",
    "CRM systems",
    "digital transformation",
    "ALO Labs",
    "ALO Education",
  ],
  authors: [{ name: "Al Aminn" }],
  creator: "Al Aminn",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon", sizes: "192x192", type: "image/png" },
      { url: "/icon", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "Alaminn",
    statusBarStyle: "black-translucent",
  },
  openGraph: {
    title: "Al Aminn — Transforming Strategy Into Scalable Operations, Growth & Intelligent Systems",
    description:
      "Executive operations leader, sales strategist, education-business growth specialist and AI-powered systems builder. Based in Bangladesh. Working globally.",
    url: resolveSiteUrl(),
    siteName: "Alaminn.info",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: `${resolveSiteUrl()}/brand/portrait.jpg`,
        width: 1280,
        height: 1280,
        alt: "Portrait of Al Aminn",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Al Aminn — Executive Operations, Growth & AI Systems",
    description:
      "Transforming strategy into scalable operations, growth and intelligent systems.",
    images: [`${resolveSiteUrl()}/brand/portrait.jpg`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
  alternates: {
    // "./" resolves against the current pathname, so every page that does not
    // set its own canonical gets a self-referencing one. A root-relative "/"
    // made every page canonicalise to the homepage.
    canonical: "./",
    types: {
      "application/rss+xml": "/feed.xml",
    },
  },
  category: "business",
};

// Viewport — required for mobile (theme color, viewport-fit for safe areas)
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.variable} ${manrope.variable} ${dmSerif.variable} relative font-body antialiased bg-background text-foreground`}
      >
        {/* Marks the document as scripted before anything is painted, so the
            no-JavaScript rules in globals.css can reveal the streamed page. */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: "document.documentElement.classList.add('js')",
          }}
        />
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
          nonce={nonce}
        >
          {children}
          <Toaster />
          <SonnerToaster richColors position="top-right" />
          <RegisterSW />
        </ThemeProvider>
      </body>
    </html>
  );
}
