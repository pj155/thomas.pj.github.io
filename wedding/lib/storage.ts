/**
 * Photo object storage.
 *  - "r2": Cloudflare R2 presigned PUT URLs. Content-Type, Cache-Control and the exact
 *    Content-Length are signed, so R2 itself rejects a file of a different size or type.
 *  - "local": dev-only; files go to .data/uploads via /api/upload and are served by /api/media.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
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

/** Env value with stray whitespace/newlines from copy-paste removed. */
const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;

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
  const origin = process.env.NEXT_PUBLIC_MEDIA_ORIGIN?.trim();
  if (!origin) throw new StorageConfigError("Photo storage isn't set up: NEXT_PUBLIC_MEDIA_ORIGIN is missing");
  if (!/^https:\/\/[^/\s]+(\/[^\s]*)?$/.test(origin)) {
    throw new StorageConfigError("Photo storage isn't set up: NEXT_PUBLIC_MEDIA_ORIGIN must look like https://pub-….r2.dev");
  }
  return `${origin.replace(/\/$/, "")}/`;
}

export function publicUrlFor(key: string): string {
  return mediaBase() + key;
}

/** True only for URLs this server issued for exactly this guest + upload. */
export function isIssuedPhotoUrl(url: unknown, guestToken: string, clientId: string): boolean {
  if (typeof url !== "string") return false;
  const base = mediaBase();
  if (!url.startsWith(base)) return false;
  const key = url.slice(base.length);
  return KEY_RE.test(key) && key.startsWith(`photos/${photoFolder(guestToken, clientId)}/`);
}

export async function presignPut(key: string, contentType: AcceptedImageType, size: number): Promise<UploadTarget> {
  const headers = { "Content-Type": contentType, "Cache-Control": CACHE_IMMUTABLE };
  if (storageDriver() === "local") {
    const exp = Math.floor(Date.now() / 1000) + UPLOAD_URL_TTL_SECONDS;
    const q = new URLSearchParams({ type: contentType, size: String(size), exp: String(exp) });
    q.set("sig", localSignature(key, contentType, size, exp));
    return { uploadUrl: `/api/upload/${key}?${q}`, publicUrl: publicUrlFor(key), headers };
  }
  const names = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;
  const missing = names.filter((n) => !env(n));
  if (missing.length) throw new StorageConfigError(`Photo storage isn't set up: ${missing.join(", ")} missing in Vercel's environment variables`);
  const R2_ACCOUNT_ID = env("R2_ACCOUNT_ID")!;
  const R2_ACCESS_KEY_ID = env("R2_ACCESS_KEY_ID")!;
  const R2_SECRET_ACCESS_KEY = env("R2_SECRET_ACCESS_KEY")!;
  const R2_BUCKET = env("R2_BUCKET")!;
  const client = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
  const url = new URL(`https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}/${key}`);
  url.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
  const signed = await client.sign(
    new Request(url, { method: "PUT", headers: { ...headers, "Content-Length": String(size) } }),
    { aws: { signQuery: true, allHeaders: true } },
  );
  return { uploadUrl: signed.url, publicUrl: publicUrlFor(key), headers };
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
