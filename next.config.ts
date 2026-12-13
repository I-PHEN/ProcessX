import type { NextConfig } from "next";

const hasDatabase = Boolean((process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? "").trim());
const hasSecret = (process.env.BETTER_AUTH_SECRET ?? "").length >= 32;
const hasGoogle = Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());

const nextConfig: NextConfig = {
  // Accounts switch on by themselves once the deployment has a database and a secret, so the
  // sign-in button never shows on a deployment that cannot sign anyone in.
  env: {
    NEXT_PUBLIC_ACCOUNTS: hasDatabase && hasSecret ? "1" : "0",
    NEXT_PUBLIC_GOOGLE_SIGNIN: hasDatabase && hasSecret && hasGoogle ? "1" : "0",
  },
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
};

export default nextConfig;
