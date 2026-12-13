import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { Providers } from "./providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Mono is only used for small labels, so it loads after first paint.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

// Headlines only ever use the 500 weight; a single static weight is far smaller
// than the full variable font with its optical-size axis.
const newsreader = Newsreader({
  variable: "--font-display",
  subsets: ["latin"],
  weight: "500",
  style: ["normal", "italic"],
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3001");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "ProcessX — See inside the plant",
  description:
    "Inspect cutaway 3D process equipment, run first-principles thermodynamic solvers, diagnose plant upsets in Equipment Autopsy, and interrogate live engineering telemetry with Gibbs.",
  keywords: [
    "ProcessX",
    "process engineering",
    "distillation",
    "heat exchanger",
    "McCabe-Thiele",
    "chemical engineering",
    "process simulation",
    "3D laboratory",
    "WebXR",
  ],
  authors: [{ name: "ProcessX" }],
  applicationName: "ProcessX",
  appleWebApp: { capable: true, title: "ProcessX", statusBarStyle: "black" },
  openGraph: {
    title: "ProcessX — See inside the plant",
    description:
      "Inspect cutaway 3D process equipment, run first-principles thermodynamic solvers, diagnose plant upsets in Equipment Autopsy, and interrogate live engineering telemetry with Gibbs.",
    type: "website",
    siteName: "ProcessX",
    images: [
      {
        url: "/og-processx.png",
        width: 1200,
        height: 630,
        alt: "ProcessX — See inside the plant. Interactive 3D chemical engineering lab.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "ProcessX — See inside the plant",
    description:
      "Inspect cutaway 3D process equipment, run first-principles thermodynamic solvers, diagnose plant upsets in Equipment Autopsy, and interrogate live engineering telemetry with Gibbs.",
    images: ["/og-processx.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0B111C" },
    { media: "(prefers-color-scheme: light)", color: "#0B111C" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable} antialiased`}
        style={{ background: 'var(--fs-canvas)', color: 'var(--fs-ink)' }}
      >
        <Providers>
          {children}
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
