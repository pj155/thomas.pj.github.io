import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { openPglite, setDb } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import { CACHE_FEED, CACHE_NONE } from "@/lib/cache-headers";
import * as messages from "@/app/api/messages/route";
import * as photos from "@/app/api/photos/route";
import * as uploadUrl from "@/app/api/upload-url/route";

const T = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const req = (path: string, body?: unknown) =>
  new NextRequest(`http://test${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = {} as never;

beforeAll(async () => setDb(await openPglite("memory")));
afterAll(() => setDb(undefined));
beforeEach(() => resetRateLimits());

describe("API routes (handlers called directly, real Postgres via PGlite)", () => {
  it("feed GET is edge-cacheable; POST is not; retries are idempotent", async () => {
    const body = { client_id: id(1), guest_token: T, guest_name: "Thomas Family", content: "Mangalashamsakal!" };
    const first = await messages.POST(req("/api/messages", body), ctx);
    expect(first.status).toBe(201);
    expect(first.headers.get("cache-control")).toBe(CACHE_NONE);
    expect((await messages.POST(req("/api/messages", body), ctx)).status).toBe(200);
    const get = await messages.GET(req("/api/messages?limit=10"), ctx);
    expect(get.headers.get("cache-control")).toBe(CACHE_FEED);
    const page = await get.json();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty("guest_token");
  });

  it("'My uploads' is never shared-cacheable", async () => {
    const res = await photos.GET(req(`/api/photos?mine=${T}`), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(CACHE_NONE);
    expect((await photos.GET(req("/api/photos"), ctx)).headers.get("cache-control")).toBe(CACHE_FEED);
  });

  it("rate-limits chat per guest token", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      codes.push((await messages.POST(req("/api/messages", { client_id: id(100 + i), guest_token: T, guest_name: "A", content: `m${i}` }), ctx)).status);
    }
    expect(codes.filter((c) => c === 201)).toHaveLength(10);
    expect(codes.at(-1)).toBe(429);
  });

  it("rejects bad uploads before issuing URLs", async () => {
    const call = (files: unknown) => uploadUrl.POST(req("/api/upload-url", { client_id: id(2), guest_token: T, files }), ctx);
    expect((await call([{ kind: "original", type: "text/html", size: 10 }])).status).toBe(415);
    expect((await call([{ kind: "original", type: "image/jpeg", size: 16 * 1024 * 1024 }])).status).toBe(413);
    expect((await call([{ kind: "thumb", type: "image/webp", size: 3 * 1024 * 1024 }])).status).toBe(413);
    expect((await call([{ kind: "thumb", type: "image/webp", size: 1000 }])).status).toBe(400); // original required
    const ok = await call([{ kind: "original", type: "image/jpeg", size: 1000 }, { kind: "thumb", type: "image/webp", size: 100 }]);
    expect(ok.status).toBe(200);
    const targets = await ok.json();
    expect(targets.original.publicUrl).toMatch(/^\/api\/media\/photos\/[0-9a-f]{32}\/original\.jpg$/);
  });
});
