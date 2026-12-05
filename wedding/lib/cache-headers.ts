/** Shared Cache-Control policies (used by next.config.ts and route handlers). */
export const CACHE_IMMUTABLE = "public, max-age=31536000, immutable";
/** Public feed reads: CDN keeps 10s, may serve stale for 30s while revalidating. */
export const CACHE_FEED = "public, max-age=0, s-maxage=10, stale-while-revalidate=30";
export const CACHE_NONE = "no-store";

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

const cc = (value: string) => [{ key: "Cache-Control", value }];

/**
 * Order matters: when several rules set the same header, the last match wins.
 * /media and /fonts are immutable, so files there MUST be versioned
 * (e.g. couple.v2.webp); never overwrite a file in place.
 */
export const headerRules: HeaderRule[] = [
  { source: "/media/:path*", headers: cc(CACHE_IMMUTABLE) },
  { source: "/fonts/:path*", headers: cc(CACHE_IMMUTABLE) },
  { source: "/api/:path*", headers: [...cc(CACHE_NONE), { key: "X-Content-Type-Options", value: "nosniff" }] },
  { source: "/api/messages", headers: cc(CACHE_FEED) },
  { source: "/api/photos", headers: cc(CACHE_FEED) },
];
