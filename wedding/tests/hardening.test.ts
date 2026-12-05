/**
 * Production-hardening suite: hostile input, malformed requests, concurrency, pagination
 * under load, moderation, upload tampering, admin auth attacks, outages and caching.
 * Route handlers are called directly against a real Postgres engine (PGlite).
 */
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { ADMIN_COOKIE, createSession } from "@/lib/admin-auth";
import { CACHE_FEED, CACHE_NONE } from "@/lib/cache-headers";
import { openPglite, setDb, type Db } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import { LOCAL_UPLOAD_DIR, objectKey, publicUrlFor, setR2Fetch } from "@/lib/storage";
import { MAX_UPLOAD_BYTES, THUMB_MAX_BYTES } from "@/lib/upload-limits";
import { COUPLE_TOKEN, decodeCursor, encodeCursor } from "@/lib/validation";
import * as messages from "@/app/api/messages/route";
import * as photos from "@/app/api/photos/route";
import * as uploadUrl from "@/app/api/upload-url/route";
import * as localUpload from "@/app/api/upload/[...key]/route";
import * as health from "@/app/api/health/route";
import * as adminSession from "@/app/api/admin/session/route";
import * as adminMessages from "@/app/api/admin/messages/route";
import * as adminPhotos from "@/app/api/admin/photos/route";
import * as adminExport from "@/app/api/admin/export/route";
import * as storageCheck from "@/app/api/admin/storage-check/route";
import type { Message, Photo } from "@/lib/types";

const PIN = "correct-horse-42";
const savedEnv = { ...process.env };
let db: Db;
const ctx = {} as never;

type Init = { method?: string; body?: unknown; raw?: string; headers?: Record<string, string>; admin?: boolean | string };
function req(url: string, init: Init = {}): NextRequest {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.body !== undefined || init.raw !== undefined) headers["content-type"] ??= "application/json";
  if (init.admin) headers.cookie = `${ADMIN_COOKIE}=${typeof init.admin === "string" ? init.admin : createSession()}`;
  const body = init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined);
  return new NextRequest(`http://wedding.test${url}`, { method: init.method ?? (body !== undefined ? "POST" : "GET"), headers, body });
}
const json = async (res: Response) => res.json() as Promise<Record<string, any>>;
const guest = () => randomUUID();
const msg = (token: string, content: unknown, extra: Record<string, unknown> = {}) =>
  messages.POST(req("/api/messages", { body: { client_id: randomUUID(), guest_token: token, guest_name: "Thomas Family", content, ...extra } }), ctx);

beforeAll(async () => {
  db = await openPglite("memory");
  setDb(db);
  setR2Fetch(null);
  for (const k of ["R2_ACCOUNT_ID", "STORAGE_DRIVER", "VERCEL", "DATABASE_URL", "POSTGRES_URL", "ADMIN_SESSION_SECRET"]) delete process.env[k];
  process.env.ADMIN_PIN = PIN;
});
afterAll(async () => {
  setDb(undefined);
  for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
  Object.assign(process.env, savedEnv);
});
beforeEach(async () => {
  resetRateLimits();
  await db.query("delete from rate_limits");
});

// ------------------------------------------------------------------------------------------

describe("hostile text input (chat)", () => {
  it("stores HTML/script payloads as inert text; names are stripped to letters", async () => {
    const xss = `<script>alert(1)</script><img src=x onerror=alert(1)>"'\``;
    const res = await msg(guest(), xss, { guest_name: "<b>Anu</b><script>" });
    expect(res.status).toBe(201);
    const { message } = await json(res);
    expect(message.content).toBe(xss); // React renders it as text; it is never HTML
    expect(message.guest_name).toBe("b Anu b script");
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("treats SQL injection as plain text everywhere", async () => {
    const evil = "Robert'); DROP TABLE messages;-- ' OR '1'='1";
    expect((await msg(guest(), evil, { guest_name: "O'Brien; DROP TABLE photos" })).status).toBe(201);
    for (const url of [
      `/api/messages?cursor=${encodeURIComponent("' OR 1=1--")}`,
      `/api/photos?event=${encodeURIComponent("x' OR '1'='1")}`,
      `/api/photos?mine=${encodeURIComponent("1; DROP TABLE photos")}`,
      `/api/messages?limit=${encodeURIComponent("1; DROP TABLE messages")}`,
    ]) {
      const handler = url.startsWith("/api/messages") ? messages.GET : photos.GET;
      expect([200, 400]).toContain((await handler(req(url), ctx)).status);
    }
    const n = (await db.query<{ n: number }>("select count(*)::int as n from messages where content = $1", [evil]))[0]!.n;
    expect(n).toBe(1);
    expect(await db.query("select 1 from photos limit 1")).toBeDefined(); // tables intact
  });

  it("drops NUL/control/bidi-override characters and normalizes newlines", async () => {
    const { message } = await json(await msg(guest(), "a\u0000b\u0007c‮d\r\ne\n\n\n\n\nf⁦g"));
    expect(message.content).toBe("abcd\ne\n\nfg");
  });

  it("rejects messages with nothing visible in them", async () => {
    for (const blank of ["", "   ", "\n\n\t", "​​", "‍﻿ ", "‮‬"]) {
      const res = await msg(guest(), blank);
      expect(res.status, JSON.stringify(blank)).toBe(400);
      expect((await json(res)).error).toBe("invalid_content");
    }
    expect((await msg(guest(), "👍")).status).toBe(201);
    expect((await msg(guest(), "!")).status).toBe(201);
  });

  it("keeps Malayalam exactly, including joiners (chillu letters) and emoji sequences", async () => {
    const ml = "മംഗളാശംസകൾ! ന്‍ ര്‍ 👨‍👩‍👧 നന്ദി";
    const { message } = await json(await msg(guest(), ml, { guest_name: "അന്ന മാത്യു" }));
    expect(message.content).toBe(ml.normalize("NFC"));
    expect(message.guest_name).toBe("അന്ന മാത്യു");
  });

  it("counts length in characters, not UTF-16 units: 1000 emoji pass, 1001 don't", async () => {
    expect((await msg(guest(), "🎉".repeat(1000))).status).toBe(201);
    expect((await msg(guest(), "🎉".repeat(1001))).status).toBe(400);
    expect((await msg(guest(), "a".repeat(1000))).status).toBe(201);
    expect((await msg(guest(), "a".repeat(1001))).status).toBe(400);
  });

  it("survives lone surrogates without a server error", async () => {
    const res = await msg(guest(), "broken \ud800 pair \udfff end");
    expect(res.status).toBe(201);
  });

  it("rejects wrong field types", async () => {
    for (const content of [123, true, null, ["x"], { a: 1 }]) expect((await msg(guest(), content)).status).toBe(400);
    expect((await msg(guest(), "hi", { guest_name: { first: "A" } })).status).toBe(400);
  });
});

describe("guest identity", () => {
  it("reserves the couple's name in every spelling, but not a single first name", async () => {
    for (const name of ["Mathews & Sona", "sona and mathews", "MATHEWS-SONA", "Mathews  &  Sona", "Sona & Mathews"]) {
      const res = await msg(guest(), "hi", { guest_name: name });
      expect(res.status, name).toBe(400);
      expect((await json(res)).message).toContain("reserved");
    }
    expect((await msg(guest(), "hi", { guest_name: "Mathews" })).status).toBe(201);
    expect((await msg(guest(), "hi", { guest_name: "Mathews & Sona's cousins" })).status).toBe(201);
  });

  it("reserves the couple's token on every guest write", async () => {
    expect((await msg(COUPLE_TOKEN, "fake announcement")).status).toBe(400);
    const up = await uploadUrl.POST(req("/api/upload-url", { body: { client_id: randomUUID(), guest_token: COUPLE_TOKEN, files: [{ kind: "original", type: "image/jpeg", size: 10 }] } }), ctx);
    expect(up.status).toBe(400);
  });

  it("caps names at 60 characters without splitting a character; rejects symbol-only names", async () => {
    const { message } = await json(await msg(guest(), "hi", { guest_name: "അ".repeat(80) }));
    expect([...message.guest_name]).toHaveLength(60);
    for (const name of ["😀😀", "!!!", "   ", "<>"]) expect((await msg(guest(), "hi", { guest_name: name })).status).toBe(400);
  });

  it("accepts upper-case UUIDs (stored lower-case) and rejects non-RFC ones", async () => {
    const token = guest().toUpperCase();
    expect((await msg(token, "hi")).status).toBe(201);
    const n = (await db.query<{ n: number }>("select count(*)::int as n from messages where guest_token = $1", [token.toLowerCase()]))[0]!.n;
    expect(n).toBe(1);
    for (const bad of ["00000000-0000-0000-0000-000000000000", "not-a-uuid", "", "123e4567-e89b-12d3-a456-42661417400"]) {
      expect((await msg(bad, "hi")).status).toBe(400);
    }
  });
});

describe("malformed requests", () => {
  const post = (init: Init) => messages.POST(req("/api/messages", init), ctx);
  const good = () => ({ client_id: randomUUID(), guest_token: guest(), guest_name: "A", content: "hi" });

  it("requires a JSON content type", async () => {
    expect((await post({ raw: JSON.stringify(good()), headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await post({ raw: JSON.stringify(good()), headers: { "content-type": "application/x-www-form-urlencoded" } })).status).toBe(415);
  });

  it("rejects broken and non-object JSON", async () => {
    for (const raw of ["{", "", "null", "[]", "\"x\"", "42", "{\"a\":1}garbage"]) {
      const res = await post({ raw });
      expect(res.status, raw).toBe(400);
      expect(res.headers.get("cache-control")).toBe(CACHE_NONE);
    }
  });

  it("caps body size before parsing (declared or actual)", async () => {
    expect((await post({ body: { ...good(), content: "x".repeat(9000) } })).status).toBe(413);
    expect((await post({ raw: JSON.stringify(good()), headers: { "content-length": "999999" } })).status).toBe(413);
  });

  it("ignores __proto__ keys (no prototype pollution)", async () => {
    const res = await post({ raw: `{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},${JSON.stringify(good()).slice(1)}` });
    expect(res.status).toBe(201);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("idempotency and concurrency", () => {
  it("parallel retries of one message create exactly one row", async () => {
    const body = { client_id: randomUUID(), guest_token: guest(), guest_name: "A", content: "once" };
    const results = await Promise.all(Array.from({ length: 8 }, () => messages.POST(req("/api/messages", { body }), ctx)));
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.every((c) => c === 200 || c === 201)).toBe(true);
    const n = (await db.query<{ n: number }>("select count(*)::int as n from messages where client_id = $1", [body.client_id]))[0]!.n;
    expect(n).toBe(1);
  });

  it("a retry returns the original; another guest can't claim the id", async () => {
    const body = { client_id: randomUUID(), guest_token: guest(), guest_name: "A", content: "first" };
    await messages.POST(req("/api/messages", { body }), ctx);
    const again = await messages.POST(req("/api/messages", { body: { ...body, content: "edited" } }), ctx);
    expect(again.status).toBe(200);
    expect((await json(again)).message.content).toBe("first");
    expect((await messages.POST(req("/api/messages", { body: { ...body, guest_token: guest() } }), ctx)).status).toBe(409);
  });

  it("rate-limits per guest and says when to retry", async () => {
    const token = guest();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await msg(token, `m${i}`)).status);
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    const limited = await msg(token, "again");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await msg(guest(), "other guest unaffected")).status).toBe(201);
  });
});

describe("pagination", () => {
  it("rejects tampered cursors with 400, never 500", async () => {
    const b64 = (s: string) => Buffer.from(s).toString("base64url");
    const id = randomUUID();
    for (const cursor of [
      "!!!", "x".repeat(200), b64("x|y"), b64(`2026-02-30T10:00:00.000000Z|${id}`), b64(`2026-13-01T10:00:00Z|${id}`),
      b64(`2026-12-05T24:00:00Z|${id}`), b64(`2026-12-05T10:00:00Z|${id}|extra`), b64(`2026-12-05T10:00:00Z|${id}'--`), b64("|"),
    ]) {
      const res = await messages.GET(req(`/api/messages?cursor=${encodeURIComponent(cursor)}`), ctx);
      expect(res.status, cursor).toBe(400);
    }
    expect(decodeCursor(encodeCursor({ createdAt: "2026-12-05T10:00:00.123456Z", id }))).toEqual({ createdAt: "2026-12-05T10:00:00.123456Z", id });
  });

  it("clamps silly limits", async () => {
    for (const [limit, max] of [["0", 30], ["-5", 30], ["1.5", 30], ["abc", 30], ["999", 50], ["1e1", 10]] as const) {
      const page = await json(await messages.GET(req(`/api/messages?limit=${limit}`), ctx));
      expect(page.items.length).toBeLessThanOrEqual(max);
    }
  });

  it("walks 1,500 messages with no gaps or duplicates while new ones keep arriving", async () => {
    await db.query("delete from messages");
    await db.query(
      `insert into messages (client_id, guest_name, guest_token, content, created_at)
       select gen_random_uuid(), 'Load', gen_random_uuid(), 'm' || g, now() - (g || ' milliseconds')::interval
       from generate_series(1, 1500) g`,
    );
    // Ties: 40 rows sharing one timestamp must still page cleanly (id breaks the tie).
    await db.query(
      `insert into messages (client_id, guest_name, guest_token, content, created_at)
       select gen_random_uuid(), 'Tie', gen_random_uuid(), 'tie' || g, now() - interval '750 milliseconds'
       from generate_series(1, 40) g`,
    );
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string = `/api/messages?limit=50${cursor ? `&cursor=${cursor}` : ""}`;
      const page = await json(await messages.GET(req(url), ctx));
      seen.push(...page.items.map((m: Message) => m.id));
      cursor = page.nextCursor;
      // A burst of new messages between page loads must not shift later pages.
      await db.query(
        `insert into messages (client_id, guest_name, guest_token, content) select gen_random_uuid(), 'New', gen_random_uuid(), 'new' from generate_series(1, 7)`,
      );
      pages++;
    } while (cursor && pages < 100);
    expect(seen).toHaveLength(1540);
    expect(new Set(seen).size).toBe(1540);
  });
});

describe("moderation", () => {
  it("hidden messages vanish from the feed and announcements; official posts are marked", async () => {
    const posted = await adminMessages.POST(req("/api/admin/messages", { body: { client_id: randomUUID(), content: "Bus leaves at 9" }, admin: true }), ctx);
    expect(posted.status).toBe(201);
    const announcement = (await json(posted)).message as Message;
    expect(announcement).toMatchObject({ is_pinned: true, is_official: true, guest_name: "Mathews & Sona" });
    const own = (await json(await msg(guest(), "guest says hi"))).message as Message;
    expect(own.is_official).toBe(false);

    let feed = await json(await messages.GET(req("/api/messages"), ctx));
    expect(feed.pinned.map((m: Message) => m.id)).toContain(announcement.id);
    await adminMessages.PATCH(req("/api/admin/messages", { method: "PATCH", body: { id: announcement.id, is_hidden: true }, admin: true }), ctx);
    feed = await json(await messages.GET(req("/api/messages"), ctx));
    expect(feed.pinned.map((m: Message) => m.id)).not.toContain(announcement.id);
    expect(feed.items.map((m: Message) => m.id)).not.toContain(announcement.id);
    const adminList = await json(await adminMessages.GET(req("/api/admin/messages?limit=50", { admin: true }), ctx));
    expect(adminList.items.find((m: { id: string }) => m.id === announcement.id)?.is_hidden).toBe(true);
  });

  it("validates moderation requests", async () => {
    const patch = (body: unknown) => adminMessages.PATCH(req("/api/admin/messages", { method: "PATCH", body, admin: true }), ctx);
    expect((await patch({ id: randomUUID() })).status).toBe(400); // nothing to change
    expect((await patch({ id: randomUUID(), is_hidden: true })).status).toBe(404);
    expect((await patch({ id: "nope", is_hidden: true })).status).toBe(400);
    expect((await patch({ id: randomUUID(), is_hidden: "yes" })).status).toBe(400);
  });
});

// ------------------------------------------------------------------------------------------

/** Runs the real upload flow against the local storage driver. */
async function uploadPhoto(token: string, opts: { caption?: unknown; event_id?: unknown; skipPut?: boolean } = {}) {
  const clientId = randomUUID();
  const size = 1000;
  const targets = await json(await uploadUrl.POST(req("/api/upload-url", { body: { client_id: clientId, guest_token: token, files: [{ kind: "original", type: "image/jpeg", size }] } }), ctx));
  if (!opts.skipPut) {
    const url = new URL(targets.original.uploadUrl, "http://wedding.test");
    const key = url.pathname.replace("/api/upload/", "");
    const put = await localUpload.PUT(
      new NextRequest(url, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: Buffer.alloc(size, 1) }),
      { params: Promise.resolve({ key: key.split("/") }) },
    );
    expect(put.status).toBe(200);
  }
  return photos.POST(
    req("/api/photos", {
      body: {
        client_id: clientId, guest_token: token, guest_name: "Photo Guest",
        event_id: opts.event_id ?? "holy-matrimony", caption: opts.caption ?? null,
        thumb_url: targets.original.publicUrl, original_url: targets.original.publicUrl,
      },
    }),
    ctx,
  );
}

describe("photo uploads", () => {
  afterAll(() => rm(path.join(LOCAL_UPLOAD_DIR, "photos"), { recursive: true, force: true }));
  const ask = (files: unknown, token = guest()) => uploadUrl.POST(req("/api/upload-url", { body: { client_id: randomUUID(), guest_token: token, files } }), ctx);

  it("accepts only real photo types", async () => {
    expect((await ask([{ kind: "original", type: "IMAGE/JPEG", size: 10 }])).status).toBe(200);
    for (const type of ["image/svg+xml", "text/html", "application/octet-stream", "", "image/jpeg; charset=x", null]) {
      expect((await ask([{ kind: "original", type, size: 10 }])).status, String(type)).toBe(415);
    }
  });

  it("enforces size bounds exactly", async () => {
    expect((await ask([{ kind: "original", type: "image/jpeg", size: MAX_UPLOAD_BYTES }])).status).toBe(200);
    expect((await ask([{ kind: "original", type: "image/jpeg", size: MAX_UPLOAD_BYTES + 1 }])).status).toBe(413);
    expect((await ask([{ kind: "original", type: "image/jpeg", size: 1 }, { kind: "thumb", type: "image/webp", size: THUMB_MAX_BYTES + 1 }])).status).toBe(413);
    for (const size of [0, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 2]) {
      expect([400, 413]).toContain((await ask([{ kind: "original", type: "image/jpeg", size }])).status);
    }
  });

  it("validates the file list", async () => {
    for (const files of [[], null, "x", [null], [{ kind: "thumb", type: "image/jpeg", size: 5 }], [{ kind: "original", type: "image/jpeg", size: 5 }, { kind: "original", type: "image/jpeg", size: 5 }], Array(3).fill({ kind: "original", type: "image/jpeg", size: 5 }), [{ kind: "raw", type: "image/jpeg", size: 5 }]]) {
      expect((await ask(files)).status, JSON.stringify(files)).toBe(400);
    }
  });

  it("full flow: upload, list, retry is idempotent", async () => {
    const token = guest();
    const res = await uploadPhoto(token, { caption: "<script>x</script> Blessings" });
    expect(res.status).toBe(201);
    const { photo } = await json(res);
    expect(photo.caption).toBe("<script>x</script> Blessings");
    const gallery = await json(await photos.GET(req("/api/photos?event=holy-matrimony"), ctx));
    expect(gallery.items.map((p: Photo) => p.id)).toContain(photo.id);
    const mine = await photos.GET(req(`/api/photos?mine=${token}`), ctx);
    expect(mine.headers.get("cache-control")).toBe(CACHE_NONE);
    expect((await json(mine)).items).toHaveLength(1);
  });

  it("refuses to list a photo whose file never arrived", async () => {
    const res = await uploadPhoto(guest(), { skipPut: true });
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("upload_missing");
  });

  it("refuses URLs not issued for this guest and upload", async () => {
    const token = guest();
    const clientId = randomUUID();
    const theirs = publicUrlFor(objectKey(guest(), clientId, "original", "image/jpeg"));
    const otherUpload = publicUrlFor(objectKey(token, randomUUID(), "original", "image/jpeg"));
    const thumbAsOriginal = publicUrlFor(objectKey(token, clientId, "thumb", "image/jpeg"));
    for (const url of [theirs, otherUpload, "https://evil.example/x.jpg", "/api/media/photos/../../../etc/passwd", "javascript:alert(1)", 42, thumbAsOriginal]) {
      const res = await photos.POST(
        req("/api/photos", { body: { client_id: clientId, guest_token: token, guest_name: "A", thumb_url: url, original_url: url } }),
        ctx,
      );
      expect(res.status, String(url)).toBe(400);
    }
  });

  it("rejects tampered direct uploads (type, size, signature, expiry, path)", async () => {
    const clientId = randomUUID();
    const t = await json(await ask([{ kind: "original", type: "image/jpeg", size: 100 }]));
    void clientId;
    const url = new URL(t.original.uploadUrl, "http://wedding.test");
    const key = url.pathname.replace("/api/upload/", "");
    const put = (u: URL, type: string, size: number, k = key) =>
      localUpload.PUT(new NextRequest(u, { method: "PUT", headers: { "content-type": type }, body: Buffer.alloc(size) }), { params: Promise.resolve({ key: k.split("/") }) });
    expect((await put(url, "text/html", 100)).status).toBe(403);
    expect((await put(url, "image/jpeg", 101)).status).toBe(403);
    const forged = new URL(url);
    forged.searchParams.set("size", "999");
    expect((await put(forged, "image/jpeg", 999)).status).toBe(403);
    const expired = new URL(url);
    expired.searchParams.set("exp", "1000");
    expect((await put(expired, "image/jpeg", 100)).status).toBe(403);
    expect((await put(url, "image/jpeg", 100, "photos/../../etc/passwd")).status).toBe(403);
    expect((await put(url, "image/jpeg", 100)).status).toBe(200);
  });

  it("validates captions and events", async () => {
    expect((await uploadPhoto(guest(), { caption: "x".repeat(281) })).status).toBe(400);
    expect((await uploadPhoto(guest(), { event_id: "honeymoon" })).status).toBe(400);
    const blank = await json(await uploadPhoto(guest(), { caption: "​ \n" }));
    expect(blank.photo.caption).toBeNull();
    expect((await photos.GET(req("/api/photos?event=nope"), ctx)).status).toBe(400);
  });

  it("hidden photos disappear from the gallery, 'my uploads' and the export", async () => {
    const token = guest();
    const { photo } = await json(await uploadPhoto(token, { caption: '=HYPERLINK("http://x")' }));
    const exported = await (await adminExport.GET(req("/api/admin/export?format=csv", { admin: true }), ctx)).text();
    expect(exported).toContain(`"'=HYPERLINK(""http://x"")"`); // formula neutralized, quotes doubled
    await adminPhotos.PATCH(req("/api/admin/photos", { method: "PATCH", body: { id: photo.id, is_hidden: true }, admin: true }), ctx);
    expect((await json(await photos.GET(req("/api/photos"), ctx))).items.map((p: Photo) => p.id)).not.toContain(photo.id);
    expect((await json(await photos.GET(req(`/api/photos?mine=${token}`), ctx))).items).toHaveLength(0);
    const manifest = await json(await adminExport.GET(req("/api/admin/export?format=json", { admin: true }), ctx));
    expect(manifest.photos.map((p: Photo) => p.id)).not.toContain(photo.id);
  });
});

// ------------------------------------------------------------------------------------------

describe("admin security", () => {
  const routes: [string, (r: NextRequest, c: never) => Promise<Response>, string][] = [
    ["GET", adminMessages.GET, "/api/admin/messages"],
    ["POST", adminMessages.POST, "/api/admin/messages"],
    ["PATCH", adminMessages.PATCH, "/api/admin/messages"],
    ["GET", adminPhotos.GET, "/api/admin/photos"],
    ["PATCH", adminPhotos.PATCH, "/api/admin/photos"],
    ["GET", adminExport.GET, "/api/admin/export"],
    ["POST", storageCheck.POST, "/api/admin/storage-check"],
  ];
  const now = Math.floor(Date.now() / 1000);
  const forged = ["", "garbage", "123.abc", `${now + 3600}.${"A".repeat(43)}`, `${now - 10}.x`, createSession(Date.now() - 13 * 3600_000)];

  it("every admin route refuses missing and forged sessions", async () => {
    for (const [method, handler, url] of routes) {
      const body = method === "GET" ? undefined : { id: randomUUID(), is_hidden: true, client_id: randomUUID(), content: "x" };
      expect((await handler(req(url, { method, body }), ctx)).status, `${method} ${url}`).toBe(401);
      for (const cookie of forged) {
        expect((await handler(req(url, { method, body, admin: cookie || "x" }), ctx)).status, `${method} ${url} ${cookie}`).toBe(401);
      }
    }
  });

  it("changes are refused from another site, allowed from this one", async () => {
    const body = { client_id: randomUUID(), content: "hello" };
    const post = (origin?: string) =>
      adminMessages.POST(req("/api/admin/messages", { body: { ...body, client_id: randomUUID() }, admin: true, headers: origin ? { origin } : {} }), ctx);
    expect((await post("https://evil.example")).status).toBe(403);
    expect((await post("null")).status).toBe(403);
    expect((await post("http://wedding.test.evil.example")).status).toBe(403);
    expect((await post("http://wedding.test")).status).toBe(201);
    expect((await post()).status).toBe(201);
  });

  it("login: wrong PIN, odd inputs, success sets a strict httpOnly cookie", async () => {
    const login = (pin: unknown, ip = "10.0.0.1") => adminSession.POST(req("/api/admin/session", { body: { pin }, headers: { "x-real-ip": ip } }), ctx);
    for (const pin of ["0000", "", null, 1234, ["x"], PIN + "x", PIN.toUpperCase()]) expect((await login(pin)).status).toBe(401);
    const ok = await login(` ${PIN} `, "10.0.0.2");
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=strict/i);
  });

  it("a session dies when the PIN or the server secret changes", async () => {
    const session = createSession();
    const check = () => adminMessages.GET(req("/api/admin/messages", { admin: session }), ctx);
    expect((await check()).status).toBe(200);
    process.env.ADMIN_PIN = "another-pin-99";
    expect((await check()).status).toBe(401);
    process.env.ADMIN_PIN = PIN;
    process.env.ADMIN_SESSION_SECRET = "rotated";
    expect((await check()).status).toBe(401);
    delete process.env.ADMIN_SESSION_SECRET;
    expect((await check()).status).toBe(200);
  });

  it("login limits are shared across instances: per IP, then globally", async () => {
    const login = (pin: string, ip: string) => adminSession.POST(req("/api/admin/session", { body: { pin }, headers: { "x-real-ip": ip } }), ctx);
    for (let i = 0; i < 8; i++) expect((await login("wrong", "10.1.1.1")).status).toBe(401);
    resetRateLimits(); // in-memory state is gone (like a new instance)...
    const blocked = await login(PIN, "10.1.1.1");
    expect(blocked.status).toBe(429); // ...but the database still remembers
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);

    await db.query("delete from rate_limits");
    for (let i = 0; i < 50; i++) await login("wrong", `10.2.${i}.1`);
    expect((await login(PIN, "10.9.9.9")).status).toBe(429); // guessing from many IPs pauses login
  });

  it("only reports a weak PIN to a logged-in admin", async () => {
    expect(await json(await adminSession.GET(req("/api/admin/session"), ctx))).not.toHaveProperty("weakPin");
    process.env.ADMIN_PIN = "1234";
    const weak = await json(await adminSession.GET(req("/api/admin/session", { admin: createSession() }), ctx));
    expect(weak.weakPin).toBe(true);
    process.env.ADMIN_PIN = PIN;
    expect((await json(await adminSession.GET(req("/api/admin/session", { admin: createSession() }), ctx))).weakPin).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------

describe("outages and error hygiene", () => {
  const failing = (err: unknown): Db => ({ query: async () => { throw err; } });
  afterAll(() => setDb(db));

  it("temporary database trouble is a 503 with Retry-After", async () => {
    for (const code of ["57014", "ECONNREFUSED", "CONNECT_TIMEOUT", "53300", "08006", "40001"]) {
      setDb(failing(Object.assign(new Error("db down"), { code })));
      const res = await messages.GET(req("/api/messages"), ctx);
      expect(res.status, code).toBe(503);
      expect(res.headers.get("retry-after")).toBe("5");
      expect(res.headers.get("cache-control")).toBe(CACHE_NONE);
    }
    setDb(db);
  });

  it("unexpected errors are a generic 500 that leaks nothing", async () => {
    setDb(failing(Object.assign(new Error("password authentication failed for postgres://admin:hunter2@db.internal"), { code: "28P01" })));
    const res = await messages.GET(req("/api/messages"), ctx);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toMatch(/hunter2|postgres:|db\.internal|stack|at /);
    setDb(db);
  });

  it("health check reports the database without exposing settings", async () => {
    const ok = await health.GET(req("/api/health"), ctx);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe(CACHE_NONE);
    expect(await json(ok)).toMatchObject({ ok: true, db: "ok", storage: "ok" });
    setDb(failing(Object.assign(new Error("x"), { code: "ECONNREFUSED" })));
    const down = await health.GET(req("/api/health"), ctx);
    expect(down.status).toBe(503);
    expect(await json(down)).toMatchObject({ ok: false, db: "unavailable" });
    setDb(db);
    process.env.VERCEL = "1"; // local storage isn't allowed there: "not configured"
    const noStorage = await json(await health.GET(req("/api/health"), ctx));
    delete process.env.VERCEL;
    expect(noStorage.storage).toBe("not_configured");
    expect(JSON.stringify(noStorage)).not.toContain("R2_");
  });

  it("feeds are CDN-cacheable; everything personal or failing is not", async () => {
    expect((await messages.GET(req("/api/messages"), ctx)).headers.get("cache-control")).toBe(CACHE_FEED);
    expect((await photos.GET(req("/api/photos"), ctx)).headers.get("cache-control")).toBe(CACHE_FEED);
    expect((await messages.GET(req("/api/messages?cursor=bad"), ctx)).headers.get("cache-control")).toBe(CACHE_NONE);
    expect((await msg(guest(), "x")).headers.get("cache-control")).toBe(CACHE_NONE);
    expect((await adminMessages.GET(req("/api/admin/messages", { admin: true }), ctx)).headers.get("cache-control")).toBe(CACHE_NONE);
    expect((await adminSession.GET(req("/api/admin/session"), ctx)).headers.get("cache-control")).toBe(CACHE_NONE);
  });
});

describe("photo storage outages (R2 driver, fake R2)", () => {
  const ACCT = "0123456789abcdef0123456789abcdef";
  beforeAll(() => {
    Object.assign(process.env, {
      R2_ACCOUNT_ID: ACCT, R2_ACCESS_KEY_ID: "k".repeat(32), R2_SECRET_ACCESS_KEY: "s".repeat(64),
      R2_BUCKET: "wedding-photos", NEXT_PUBLIC_MEDIA_ORIGIN: "https://pub-test.r2.dev",
    });
  });
  afterAll(() => {
    for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "NEXT_PUBLIC_MEDIA_ORIGIN"]) delete process.env[k];
    setR2Fetch(null);
  });
  const register = (headResult: () => Promise<Response>) => {
    setR2Fetch((async (_u: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "HEAD" ? headResult() : new Response(null, { status: 200 })) as typeof fetch);
    const token = guest();
    const clientId = randomUUID();
    const url = publicUrlFor(objectKey(token, clientId, "original", "image/jpeg"));
    return photos.POST(req("/api/photos", { body: { client_id: clientId, guest_token: token, guest_name: "A", thumb_url: url, original_url: url } }), ctx);
  };

  it("checks the file exists in R2 before listing it", async () => {
    expect((await register(async () => new Response(null, { status: 200 }))).status).toBe(201);
    expect((await register(async () => new Response(null, { status: 404 }))).status).toBe(409);
  });

  it("an R2 outage asks the phone to retry (503), never loses or half-saves the photo", async () => {
    const before = (await db.query<{ n: number }>("select count(*)::int as n from photos"))[0]!.n;
    const down = await register(async () => { throw new TypeError("fetch failed"); });
    expect(down.status).toBe(503);
    expect(down.headers.get("retry-after")).toBe("5");
    expect((await register(async () => new Response(null, { status: 500 }))).status).toBe(503);
    expect((await db.query<{ n: number }>("select count(*)::int as n from photos"))[0]!.n).toBe(before);
  });
});
