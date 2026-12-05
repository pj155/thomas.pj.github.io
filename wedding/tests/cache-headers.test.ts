import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";
import { CACHE_FEED, CACHE_IMMUTABLE } from "@/lib/cache-headers";

/** Resolve like Next.js: every matching rule applies, last one wins per header. */
async function cacheControlFor(path: string): Promise<string | undefined> {
  const rules = await nextConfig.headers!();
  let value: string | undefined;
  for (const r of rules) {
    const re = new RegExp(`^${r.source.replace(/:path\*/g, ".*")}$`);
    if (re.test(path)) value = r.headers.find((h) => h.key === "Cache-Control")?.value ?? value;
  }
  return value;
}

describe("next.config cache headers", () => {
  it("serves media immutable for a year", async () => {
    expect(CACHE_IMMUTABLE).toBe("public, max-age=31536000, immutable");
    expect(await cacheControlFor("/media/couple.v1.webp")).toBe(CACHE_IMMUTABLE);
  });
  it("edge-caches feed reads briefly", async () => {
    expect(CACHE_FEED).toContain("s-maxage=10");
    expect(CACHE_FEED).toContain("stale-while-revalidate=30");
    expect(await cacheControlFor("/api/messages")).toBe(CACHE_FEED);
    expect(await cacheControlFor("/api/photos")).toBe(CACHE_FEED);
  });
  it("never caches admin or upload-url", async () => {
    expect(await cacheControlFor("/api/admin/pin")).toBe("no-store");
    expect(await cacheControlFor("/api/upload-url")).toBe("no-store");
  });
});
