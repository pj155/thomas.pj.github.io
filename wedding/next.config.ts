import type { NextConfig } from "next";
import { headerRules } from "./lib/cache-headers";

const mediaOrigin = process.env.NEXT_PUBLIC_MEDIA_ORIGIN;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // lib/db.ts reads the schema at runtime to set up a fresh database.
  outputFileTracingIncludes: { "/api/**": ["./db/schema.sql"] },
  reactStrictMode: true,
  // /_next/static is already served immutable by Next.js.
  async headers() {
    return headerRules;
  },
  images: {
    // Thumbnails are pre-compressed on the client; skip the optimizer to save cold starts.
    unoptimized: true,
    remotePatterns: mediaOrigin ? [new URL(`${mediaOrigin.replace(/\/$/, "")}/**`)] : [],
  },
};

export default nextConfig;
