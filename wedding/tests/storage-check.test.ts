import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { checkStorage, cleanSetting, presignPut, setStorageProbe } from "@/lib/storage";
import * as uploadUrl from "@/app/api/upload-url/route";
import * as storageCheck from "@/app/api/admin/storage-check/route";

const saved = { ...process.env };
const ORIGIN = "https://mathews-sona.example";
const ACCT = "0123456789abcdef0123456789abcdef";
const SECRET = "s".repeat(64);

beforeEach(() => {
  setStorageProbe(null);
  Object.assign(process.env, {
    VERCEL: "1",
    R2_ACCOUNT_ID: ACCT,
    R2_ACCESS_KEY_ID: "k".repeat(32),
    R2_SECRET_ACCESS_KEY: SECRET,
    R2_BUCKET: "wedding-photos",
    NEXT_PUBLIC_MEDIA_ORIGIN: "https://pub-123.r2.dev",
  });
});
afterAll(() => setStorageProbe(null));
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

const r2Error = (code: string, status = 403) => new Response(`<?xml version="1.0"?><Error><Code>${code}</Code><Message>m</Message></Error>`, { status });

/** A fake R2: `put` decides the upload result; public reads echo what was stored. */
function fakeR2(put: () => Response, cors: Record<string, string> = { "access-control-allow-origin": ORIGIN, "access-control-allow-methods": "PUT", "access-control-allow-headers": "cache-control, content-type" }): typeof fetch {
  let stored = "";
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PUT") {
      const res = put();
      if (res.ok) stored = String(init.body);
      return res;
    }
    if (init?.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    expect(url).toMatch(/^https:\/\/pub-123\.r2\.dev\/healthcheck\//);
    return stored ? new Response(stored) : new Response("", { status: 404 });
  }) as typeof fetch;
}

describe("admin photo-storage check", () => {
  it("passes when upload, public link and CORS all work", async () => {
    const steps = await checkStorage(ORIGIN, fakeR2(() => new Response(null, { status: 200 })));
    expect(steps.map((s) => [s.name, s.ok])).toEqual([
      ["Settings", true],
      ["R2 keys & permission", true],
      ["Guest-style upload", true],
      ["Public photo link", true],
      ["Uploads from this site (CORS)", true],
    ]);
  });

  it.each([
    ["SignatureDoesNotMatch", "R2_SECRET_ACCESS_KEY"],
    ["InvalidAccessKeyId", "R2_ACCESS_KEY_ID"],
    ["Unauthorized", "R2_ACCESS_KEY_ID"], // what R2 actually returns for an unknown key ID
    ["AccessDenied", "Object Read & Write"],
    ["NoSuchBucket", "R2_BUCKET"],
  ])("explains R2 %s by naming the setting to fix", async (code, hint) => {
    const steps = await checkStorage(ORIGIN, fakeR2(() => r2Error(code)));
    const upload = steps.find((s) => s.name === "R2 keys & permission")!;
    expect(upload.ok).toBe(false);
    expect(upload.detail).toContain(hint);
    expect(upload.detail).not.toContain(SECRET); // never echoes the secret value
    expect(steps.some((s) => s.name === "Guest-style upload" || s.name === "Public photo link")).toBe(false);
  });

  it("tells an app-side signing problem apart from wrong settings", async () => {
    const pickyR2 = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const signed = new URL(String(input)).searchParams.get("X-Amz-SignedHeaders");
      if (init?.method === "PUT") return signed === "host" ? new Response(null, { status: 200 }) : r2Error("SignatureDoesNotMatch");
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const steps = await checkStorage(null, pickyR2);
    expect(steps.find((s) => s.name === "R2 keys & permission")?.ok).toBe(true);
    const guest = steps.find((s) => s.name === "Guest-style upload")!;
    expect(guest.ok).toBe(false);
    expect(guest.detail).toContain("app problem");
    expect(guest.detail).toContain("SignatureDoesNotMatch");
  });

  it("flags a public URL for another bucket, and a site missing from CORS", async () => {
    const other = (async (_: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PUT" ? new Response(null, { status: 200 }) : init?.method === "OPTIONS" ? new Response(null, { status: 403 }) : new Response("", { status: 404 })) as typeof fetch;
    const steps = await checkStorage(ORIGIN, other);
    expect(steps.find((s) => s.name === "Public photo link")?.detail).toContain("Public Development URL");
    expect(steps.find((s) => s.name.includes("CORS"))?.detail).toContain(ORIGIN);
  });

  it("reports missing settings without touching the network", async () => {
    delete process.env.R2_SECRET_ACCESS_KEY;
    const steps = await checkStorage(ORIGIN, (() => { throw new Error("no network expected"); }) as typeof fetch);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ ok: false });
    expect(steps[0]!.detail).toContain("R2_SECRET_ACCESS_KEY");
  });

  it("strips invisible copy-paste characters from settings", async () => {
    expect(cleanSetting(" \u200Bab\u00A0cd\uFEFF\n")).toBe("abcd");
    expect(cleanSetting('"wedding-photos"')).toBe("wedding-photos");
    expect(cleanSetting(" \u200B ")).toBeUndefined();
    Object.assign(process.env, {
      R2_ACCOUNT_ID: `${ACCT}\u200B`,
      R2_BUCKET: "\u00A0wedding-photos\r\n",
      NEXT_PUBLIC_MEDIA_ORIGIN: "\uFEFFhttps://pub-123.r2.dev/ ",
    });
    const t = await presignPut("photos/0123456789abcdef0123456789abcdef/original.jpg", "image/jpeg", 1000);
    expect(t.uploadUrl.startsWith(`https://${ACCT}.r2.cloudflarestorage.com/wedding-photos/photos/`)).toBe(true);
    expect(t.publicUrl).toMatch(/^https:\/\/pub-123\.r2\.dev\/photos\//);
  });

  it("names a setting with the wrong shape (length only, never the value)", async () => {
    Object.assign(process.env, { R2_ACCOUNT_ID: "https://dash.cloudflare.com/x/r2", R2_SECRET_ACCESS_KEY: "cfTokenValue_0123456789abcdefghijklmnop" });
    const [settings] = await checkStorage(null, (() => { throw new Error("no network expected"); }) as typeof fetch);
    expect(settings!.ok).toBe(false);
    expect(settings!.detail).toContain("R2_ACCOUNT_ID should be the 32-character ID");
    expect(settings!.detail).toContain("R2_SECRET_ACCESS_KEY should be 64 letters and digits but has 39 characters");
    expect(settings!.detail).toContain("Token value");
    expect(settings!.detail).not.toContain("cfTokenValue");
    expect(settings!.detail).not.toContain("R2_ACCESS_KEY_ID");
  });

  it("verifies the keys with R2 before issuing upload links, and names the problem", async () => {
    const call = (n: number) =>
      uploadUrl.POST(
        new NextRequest("http://test/api/upload-url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ client_id: `00000000-0000-4000-8000-00000000000${n}`, guest_token: "11111111-1111-4111-8111-111111111111", files: [{ kind: "original", type: "image/jpeg", size: 1000 }] }),
        }),
        {} as never,
      );
    const rejecting = vi.fn(async () => r2Error("Unauthorized", 401));
    setStorageProbe(rejecting as unknown as typeof fetch);
    const res = await call(1);
    expect(res.status).toBe(503);
    expect((await res.json()).message).toContain("R2_ACCESS_KEY_ID");
    expect((await call(2)).status).toBe(503);
    expect(rejecting).toHaveBeenCalledTimes(1); // the verdict is cached, not re-probed per upload

    const accepting = vi.fn(async () => new Response(null, { status: 200 }));
    setStorageProbe(accepting as unknown as typeof fetch);
    expect((await call(3)).status).toBe(200);
    expect((await call(4)).status).toBe(200);
    expect(accepting).toHaveBeenCalledTimes(1);

    setStorageProbe((async () => { throw new TypeError("fetch failed"); }) as typeof fetch);
    expect((await call(5)).status).toBe(200); // an R2 blip never blocks uploads
    setStorageProbe(async () => new Response("", { status: 503 }));
    expect((await call(6)).status).toBe(200);
  });

  it("is admin-only", async () => {
    const res = await storageCheck.POST(new NextRequest("http://test/api/admin/storage-check", { method: "POST" }), {} as never);
    expect(res.status).toBe(401);
  });
});
