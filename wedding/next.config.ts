import type { NextConfig } from "next";
import { headerRules } from "./lib/cache-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // lib/db.ts reads the schema at runtime to set up a fresh database.
  outputFileTracingIncludes: { "/api/**": ["./db/schema.sql"] },
  reactStrictMode: true,
  // /_next/static is already served immutable by Next.js.
  async headers() {
    return headerRules;
  },
  // Thumbnails are pre-compressed on the client and served from the R2 CDN as-is.
  images: { unoptimized: true },
};

export default nextConfig;
