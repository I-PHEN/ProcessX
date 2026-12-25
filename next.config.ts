import type { NextConfig } from "next";

const hasDatabase = Boolean((process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? "").trim());
const hasSecret = (process.env.BETTER_AUTH_SECRET ?? "").length >= 32;
const hasGoogle = Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
// Mirrors emailSender() in src/lib/server/mailer.ts: Resend with our own domain, or Gmail.
const hasEmail = Boolean(
  (process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()) ||
    (process.env.GMAIL_USER?.trim() && process.env.GMAIL_APP_PASSWORD?.trim()) ||
    (process.env.EMAIL_DEV_LOG === "1" && process.env.NODE_ENV !== "production"),
);

const nextConfig: NextConfig = {
  // Accounts switch on by themselves once the deployment has a database and a secret, so the
  // sign-in button never shows on a deployment that cannot sign anyone in.
  env: {
    NEXT_PUBLIC_ACCOUNTS: hasDatabase && hasSecret ? "1" : "0",
    NEXT_PUBLIC_GOOGLE_SIGNIN: hasDatabase && hasSecret && hasGoogle ? "1" : "0",
    NEXT_PUBLIC_EMAIL_SIGNIN: hasDatabase && hasSecret && hasEmail ? "1" : "0",
  },
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  reactStrictMode: true,
  // "Plants" became "Labs" in December 2026; installed apps and shared links still ask for the old name.
  // Pictures, voices and the baked light keep their names for weeks: a day without asking again.
  headers: async () =>
    ['hero', 'audio', 'env'].map((dir) => ({
      source: `/${dir}/:file*`,
      headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
    })),
  redirects: async () => [{ source: "/plants", destination: "/labs", permanent: true }],
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
};

export default nextConfig;
