/** Shared Cache-Control policies (used by next.config.ts and route handlers). */
export const CACHE_IMMUTABLE = "public, max-age=31536000, immutable";
/** Public feed reads: CDN keeps 10s, may serve stale for 30s while revalidating. */
export const CACHE_FEED = "public, max-age=0, s-maxage=10, stale-while-revalidate=30";
export const CACHE_NONE = "no-store";

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

const cc = (value: string) => [{ key: "Cache-Control", value }];

/**
 * next.config headers OVERRIDE headers set by route handlers, and can't vary by
 * method or query. So /api/* Cache-Control is set in each handler instead:
 *   GET /api/messages, GET /api/photos  -> CACHE_FEED
 *   GET /api/photos?mine=…              -> CACHE_NONE (per-guest)
 *   every POST/PATCH, admin, upload-url -> CACHE_NONE (lib/http.ts default)
 *
 * /media and /fonts are immutable, so files there MUST be versioned
 * (e.g. couple.v2.webp); never overwrite a file in place.
 */
export const headerRules: HeaderRule[] = [
  {
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
    ],
  },
  { source: "/media/:path*", headers: cc(CACHE_IMMUTABLE) },
  { source: "/fonts/:path*", headers: cc(CACHE_IMMUTABLE) },
  { source: "/admin", headers: [...cc(CACHE_NONE), { key: "X-Robots-Tag", value: "noindex" }] },
];
