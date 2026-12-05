/**
 * Photo object storage.
 *  - "r2": Cloudflare R2 presigned PUT URLs. Content-Type, Cache-Control and the exact
 *    Content-Length are signed, so R2 itself rejects a file of a different size or type.
 *  - "local": dev-only; files go to .data/uploads via /api/upload and are served by /api/media.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { CACHE_IMMUTABLE } from "./cache-headers";
import type { UploadKind, UploadTarget } from "./types";
import type { AcceptedImageType } from "./upload-limits";

export const UPLOAD_URL_TTL_SECONDS = 900;
export const LOCAL_UPLOAD_DIR = path.join(process.cwd(), ".data", "uploads");

const EXT: Record<AcceptedImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};
export const MIME_BY_EXT: Record<string, AcceptedImageType> = Object.fromEntries(
  Object.entries(EXT).map(([mime, ext]) => [ext, mime as AcceptedImageType]),
);

export const KEY_RE = /^photos\/[0-9a-f]{32}\/(thumb|original)\.(jpg|png|webp|avif|gif|heic|heif)$/;

export type StorageDriver = "r2" | "local";

/** A deployment setting is missing or wrong: reported to the uploader by name (no secrets). */
export class StorageConfigError extends Error {
  readonly name = "StorageConfigError";
}

/** Storage is temporarily unreachable: the request may be retried. */
export class StorageUnavailableError extends Error {
  readonly name = "StorageUnavailableError";
}

/**
 * Removes what copy-paste can add to a setting: spaces and line breaks anywhere (incl.
 * non-breaking), zero-width characters, and wrapping quotes. None of these values
 * (hex IDs/keys, bucket names, URLs) can legitimately contain any of them.
 */
export function cleanSetting(value: string | undefined): string | undefined {
  return value?.replace(/[\s\u00AD\u180E\u200B-\u200F\u2060\uFEFF]/g, "").replace(/^["'`]+|["'`]+$/g, "") || undefined;
}
const env = (name: string): string | undefined => cleanSetting(process.env[name]);

export function storageDriver(): StorageDriver {
  const d = env("STORAGE_DRIVER") ?? (env("R2_ACCOUNT_ID") ? "r2" : "local");
  if (d !== "r2" && d !== "local") throw new StorageConfigError(`Unknown STORAGE_DRIVER "${d}"`);
  if (d === "local" && process.env.VERCEL) {
    throw new StorageConfigError("Photo storage isn't set up: R2_ACCOUNT_ID is missing in Vercel's environment variables");
  }
  return d;
}

/**
 * Folder derived from (guest_token, client_id): retries overwrite the same object
 * (idempotent), and nobody can target another guest's key without their token.
 */
export function photoFolder(guestToken: string, clientId: string): string {
  return createHash("sha256").update(`${guestToken}:${clientId}`).digest("hex").slice(0, 32);
}

export function objectKey(guestToken: string, clientId: string, kind: UploadKind, type: AcceptedImageType): string {
  return `photos/${photoFolder(guestToken, clientId)}/${kind}.${EXT[type]}`;
}

function mediaBase(): string {
  if (storageDriver() === "local") return "/api/media/";
  // Literal process.env.NEXT_PUBLIC_* so Next.js can inline it at build time.
  const origin = cleanSetting(process.env.NEXT_PUBLIC_MEDIA_ORIGIN);
  if (!origin) throw new StorageConfigError("Photo storage isn't set up: NEXT_PUBLIC_MEDIA_ORIGIN is missing");
  if (!/^https:\/\/[^/\s]+(\/[^\s]*)?$/.test(origin)) {
    throw new StorageConfigError("Photo storage isn't set up: NEXT_PUBLIC_MEDIA_ORIGIN must look like https://pub-….r2.dev");
  }
  return `${origin.replace(/\/$/, "")}/`;
}

export function publicUrlFor(key: string): string {
  return mediaBase() + key;
}

/** The object key, only for URLs this server issued for exactly this guest + upload. */
export function issuedKey(url: unknown, guestToken: string, clientId: string): string | null {
  if (typeof url !== "string") return null;
  const base = mediaBase();
  if (!url.startsWith(base)) return null;
  const key = url.slice(base.length);
  return KEY_RE.test(key) && key.startsWith(`photos/${photoFolder(guestToken, clientId)}/`) ? key : null;
}

export function isIssuedPhotoUrl(url: unknown, guestToken: string, clientId: string): boolean {
  return issuedKey(url, guestToken, clientId) !== null;
}

/** Null when photo storage is fully configured; otherwise what's wrong (no network calls). */
export function storageProblem(): string | null {
  try {
    if (storageDriver() === "r2") r2Config();
    mediaBase();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * Whether an upload actually landed (so a photo row never points at nothing).
 * Throws StorageUnavailableError when storage can't be asked right now.
 */
export async function uploadExists(key: string): Promise<boolean> {
  if (!KEY_RE.test(key)) return false;
  if (storageDriver() === "local") {
    return stat(path.join(LOCAL_UPLOAD_DIR, key)).then((s) => s.isFile() && s.size > 0, () => false);
  }
  const fetchImpl = r2Fetch;
  if (!fetchImpl) return true; // tests without a fake R2
  const cfg = r2Config();
  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: "s3", region: "auto" });
  const signed = await client.sign(r2ObjectUrl(cfg, key), { method: "HEAD" });
  let res: Response;
  try {
    res = await fetchImpl(signed.url, { method: "HEAD", headers: signed.headers, signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new StorageUnavailableError("Couldn't reach photo storage");
  }
  if (res.ok) return true;
  if (res.status === 404) return false;
  if (res.status === 401 || res.status === 403) throw new StorageConfigError(`Photo storage rejected the server's keys (${res.status})`);
  throw new StorageUnavailableError(`Photo storage answered ${res.status}`);
}

export async function presignPut(key: string, contentType: AcceptedImageType, size: number): Promise<UploadTarget> {
  const headers = { "Content-Type": contentType, "Cache-Control": CACHE_IMMUTABLE };
  if (storageDriver() === "local") {
    const exp = Math.floor(Date.now() / 1000) + UPLOAD_URL_TTL_SECONDS;
    const q = new URLSearchParams({ type: contentType, size: String(size), exp: String(exp) });
    q.set("sig", localSignature(key, contentType, size, exp));
    return { uploadUrl: `/api/upload/${key}?${q}`, publicUrl: publicUrlFor(key), headers };
  }
  const cfg = r2Config();
  await ensureR2AcceptsKeys(cfg);
  return { uploadUrl: await signR2Put(cfg, key, headers, size), publicUrl: publicUrlFor(key), headers };
}

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

function r2Config(): R2Config {
  const names = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;
  const missing = names.filter((n) => !env(n));
  if (missing.length) throw new StorageConfigError(`Photo storage isn't set up: ${missing.join(", ")} missing in Vercel's environment variables`);
  const cfg = { accountId: env("R2_ACCOUNT_ID")!, accessKeyId: env("R2_ACCESS_KEY_ID")!, secretAccessKey: env("R2_SECRET_ACCESS_KEY")!, bucket: env("R2_BUCKET")! };
  // Shapes R2 itself requires; caught here they're named, instead of surfacing in the
  // browser as a bare "no connection" (e.g. a dashboard URL pasted as the account ID).
  const shape = (name: string, value: string, re: RegExp, want: string, extra = "") =>
    re.test(value) ? [] : [`${name} should be ${want} but has ${value.length} characters${extra}`];
  const wrong = [
    ...shape("R2_ACCOUNT_ID", cfg.accountId, /^[0-9a-f]{32}$/i, "the 32-character ID from your Cloudflare dashboard address"),
    ...shape("R2_ACCESS_KEY_ID", cfg.accessKeyId, /^[0-9a-z]{32}$/i, "32 letters and digits"),
    ...shape("R2_SECRET_ACCESS_KEY", cfg.secretAccessKey, /^[0-9a-z]{64}$/i, "64 letters and digits", ' (use the "Secret Access Key", not the "Token value")'),
    ...(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(cfg.bucket) ? [] : ["R2_BUCKET isn't a valid bucket name (lowercase letters, digits and hyphens)"]),
  ];
  if (wrong.length) throw new StorageConfigError(`Photo storage isn't set up: ${wrong.join("; ")}.`);
  return cfg;
}

// ---------------------------------------------------------------- key verification

const KEYS_OK_MS = 10 * 60_000;
const KEYS_BAD_MS = 60_000;
let r2Fetch: typeof fetch | null = (input, init) => fetch(input, init);
let probeState: { until: number; error?: StorageConfigError } = { until: 0 };
let probeInflight: Promise<void> | null = null;

/** Test hook: the fetch used for the server's own R2 calls; null skips them. */
export function setR2Fetch(impl: typeof fetch | null): void {
  r2Fetch = impl;
  probeState = { until: 0 };
  probeInflight = null;
}

/**
 * Before handing out upload links, confirm once per instance (cached) that R2 accepts
 * the keys. A rejected browser upload has no CORS headers, so without this a wrong key
 * looks like "no connection" on every phone; here R2's answer is readable and named.
 * R2 outages and network blips don't block uploads: only a definite 4xx does.
 */
async function ensureR2AcceptsKeys(cfg: R2Config): Promise<void> {
  const fetchImpl = r2Fetch;
  if (!fetchImpl) return;
  if (Date.now() < probeState.until) {
    if (probeState.error) throw probeState.error;
    return;
  }
  probeInflight ??= (async () => {
    try {
      const res = await fetchImpl(await signR2Put(cfg, CHECK_KEY, null, 2), {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: "ok",
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) probeState = { until: Date.now() + KEYS_OK_MS };
      else if (res.status >= 400 && res.status < 500) {
        const why = explainR2Error(res.status, await res.text().catch(() => ""), cfg);
        probeState = { until: Date.now() + KEYS_BAD_MS, error: new StorageConfigError(`Photo storage rejected the upload keys: ${why}`) };
      }
    } catch {
      /* unreachable or slow: let this upload try anyway */
    } finally {
      probeInflight = null;
    }
  })();
  await probeInflight;
  if (probeState.error && Date.now() < probeState.until) throw probeState.error;
}

const r2ObjectUrl = (cfg: R2Config, key: string) => `https://${cfg.accountId}.r2.cloudflarestorage.com/${cfg.bucket}/${key}`;

/** Signs Content-Type, Cache-Control and Content-Length; `null` headers signs the host only (the self-test's baseline). */
async function signR2Put(cfg: R2Config, key: string, headers: Record<string, string> | null, size: number): Promise<string> {
  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: "s3", region: "auto" });
  const url = new URL(r2ObjectUrl(cfg, key));
  url.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
  const signed = headers
    ? await client.sign(new Request(url, { method: "PUT", headers: { ...headers, "Content-Length": String(size) } }), { aws: { signQuery: true, allHeaders: true } })
    : await client.sign(new Request(url, { method: "PUT" }), { aws: { signQuery: true } });
  return signed.url;
}

// ---------------------------------------------------------------- self-test (admin)

export interface StorageCheckStep {
  name: string;
  ok: boolean;
  detail: string;
}

const CHECK_KEY = "healthcheck/storage-check.txt";

/**
 * Exercises the real upload path from the server, where R2's error codes are readable.
 * (In the browser a rejected upload has no CORS headers, so it only looks like "no connection".)
 */
export async function checkStorage(siteOrigin: string | null, fetchImpl: typeof fetch = fetch): Promise<StorageCheckStep[]> {
  const steps: StorageCheckStep[] = [];
  const timeout = () => AbortSignal.timeout(8_000);
  let cfg: R2Config;
  try {
    if (storageDriver() === "local") return [{ name: "Settings", ok: true, detail: "Using local development storage (no R2 needed)." }];
    cfg = r2Config();
    mediaBase();
    steps.push({ name: "Settings", ok: true, detail: `All five photo-storage settings are present (bucket "${cfg.bucket}").` });
  } catch (err) {
    return [{ name: "Settings", ok: false, detail: err instanceof Error ? err.message : String(err) }];
  }

  const body = `ok ${new Date().toISOString()}`;
  const headers = { "Content-Type": "text/plain", "Cache-Control": "no-store" };
  const put = async (signedHeaders: Record<string, string> | null) =>
    fetchImpl(await signR2Put(cfg, CHECK_KEY, signedHeaders, Buffer.byteLength(body)), { method: "PUT", headers, body, signal: timeout() });
  let uploaded = false;
  try {
    // 1) Host-only signature: isolates the keys, token permission and bucket.
    const base = await put(null);
    steps.push({ name: "R2 keys & permission", ok: base.ok, detail: base.ok ? "R2 accepted the keys and a test upload to the bucket." : explainR2Error(base.status, await base.text().catch(() => ""), cfg) });
    if (base.ok) {
      // 2) Signed exactly as guests' uploads are (type, cache and size locked).
      const full = await put(headers);
      uploaded = full.ok;
      steps.push({
        name: "Guest-style upload",
        ok: full.ok,
        detail: full.ok
          ? "R2 accepted an upload signed the way guests' phones send photos."
          : `Your settings are fine, but R2 rejected the upload format the app uses (${full.status} ${await r2Reason(full)}). This is an app problem, not your settings.`,
      });
    }
  } catch {
    steps.push({ name: "R2 keys & permission", ok: false, detail: `Couldn't reach ${cfg.accountId}.r2.cloudflarestorage.com. Check R2_ACCOUNT_ID: it's the 32-character ID in your Cloudflare dashboard address.` });
  }

  if (uploaded) {
    const url = publicUrlFor(CHECK_KEY);
    try {
      const res = await fetchImpl(`${url}?t=${Date.now()}`, { cache: "no-store", signal: timeout() });
      const text = res.ok ? await res.text() : "";
      steps.push(
        text === body
          ? { name: "Public photo link", ok: true, detail: "Uploaded photos are viewable at NEXT_PUBLIC_MEDIA_ORIGIN." }
          : res.ok || res.status === 404
            ? { name: "Public photo link", ok: false, detail: `NEXT_PUBLIC_MEDIA_ORIGIN doesn't serve bucket "${cfg.bucket}". Use the "Public Development URL" from that bucket's Settings.` }
            : { name: "Public photo link", ok: false, detail: `The public link answered ${res.status}. Turn on the r2.dev "Public Development URL" in the bucket's Settings.` },
      );
    } catch {
      steps.push({ name: "Public photo link", ok: false, detail: `Couldn't reach ${new URL(url).host}. Check NEXT_PUBLIC_MEDIA_ORIGIN.` });
    }
  }

  if (siteOrigin) {
    try {
      const res = await fetchImpl(r2ObjectUrl(cfg, CHECK_KEY), {
        method: "OPTIONS",
        headers: { Origin: siteOrigin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "cache-control,content-type" },
        signal: timeout(),
      });
      const allowOrigin = res.headers.get("access-control-allow-origin");
      const allowHeaders = (res.headers.get("access-control-allow-headers") ?? "").toLowerCase();
      const ok =
        res.ok &&
        (allowOrigin === siteOrigin || allowOrigin === "*") &&
        /\bput\b/i.test(res.headers.get("access-control-allow-methods") ?? "") &&
        (allowHeaders.includes("*") || (allowHeaders.includes("content-type") && allowHeaders.includes("cache-control")));
      steps.push({
        name: "Uploads from this site (CORS)",
        ok,
        detail: ok
          ? `Browsers on ${siteOrigin} may upload.`
          : `Add "${siteOrigin}" to the bucket's CORS policy (AllowedOrigins), with AllowedMethods ["PUT"] and AllowedHeaders ["content-type", "cache-control"].`,
      });
    } catch {
      steps.push({ name: "Uploads from this site (CORS)", ok: false, detail: "Couldn't run the CORS check; try again." });
    }
  }
  return steps;
}

async function r2Reason(res: Response): Promise<string> {
  const xml = await res.text().catch(() => "");
  return [/<Code>([^<]+)<\/Code>/.exec(xml)?.[1], /<Message>([^<]+)<\/Message>/.exec(xml)?.[1]].filter(Boolean).join(": ");
}

function explainR2Error(status: number, xml: string, cfg: R2Config): string {
  const code = /<Code>([^<]+)<\/Code>/.exec(xml)?.[1] ?? "";
  switch (code) {
    // R2 answers 401 Unauthorized for an unknown key ID (e.g. from a deleted or re-created token).
    case "InvalidAccessKeyId":
    case "Unauthorized":
      return "Cloudflare doesn't recognise R2_ACCESS_KEY_ID. It may belong to a deleted or re-created token: copy the Access Key ID from your current R2 API token.";
    case "SignatureDoesNotMatch":
      return 'R2_SECRET_ACCESS_KEY doesn\'t belong to R2_ACCESS_KEY_ID. Paste the "Secret Access Key" from the same token (not the "Token value").';
    case "AccessDenied":
      return `The R2 API token isn't allowed to write to "${cfg.bucket}". Give it "Object Read & Write" for this bucket.`;
    case "NoSuchBucket":
      return `There's no bucket named "${cfg.bucket}" in this Cloudflare account. Check R2_BUCKET and R2_ACCOUNT_ID.`;
    default: {
      const message = /<Message>([^<]+)<\/Message>/.exec(xml)?.[1];
      const hint = /access key/i.test(message ?? "") ? " Check R2_ACCESS_KEY_ID." : "";
      return `R2 refused the test upload (${status}${code ? ` ${code}` : ""}${message ? `: ${message}` : ""}).${hint}`;
    }
  }
}

// ---------------------------------------------------------------- local driver

const g = globalThis as typeof globalThis & { __weddingLocalSecret?: string };

function localSecret(): string {
  g.__weddingLocalSecret ??= process.env.LOCAL_UPLOAD_SECRET ?? randomBytes(32).toString("hex");
  return g.__weddingLocalSecret;
}

function localSignature(key: string, type: string, size: number, exp: number): string {
  return createHmac("sha256", localSecret()).update(`${key}|${type}|${size}|${exp}`).digest("base64url");
}

export function verifyLocalUpload(
  key: string,
  q: URLSearchParams,
): { ok: true; type: AcceptedImageType; size: number } | { ok: false; reason: string } {
  const type = q.get("type") ?? "";
  const size = Number(q.get("size"));
  const exp = Number(q.get("exp"));
  const sig = q.get("sig") ?? "";
  if (!KEY_RE.test(key)) return { ok: false, reason: "bad key" };
  if (!Number.isInteger(exp) || exp < Date.now() / 1000) return { ok: false, reason: "expired" };
  const expected = Buffer.from(localSignature(key, type, size, exp));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "bad signature" };
  return { ok: true, type: type as AcceptedImageType, size };
}
