import type { NextRequest } from "next/server";
import { HttpProblem, json, readJson, route, tooMany } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { objectKey, presignPut } from "@/lib/storage";
import type { UploadKind, UploadUrlResponse } from "@/lib/types";
import { MAX_UPLOAD_BYTES, THUMB_MAX_BYTES, isAcceptedImageType } from "@/lib/upload-limits";
import { requireGuestToken, requireUuid } from "@/lib/validation";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

const LIMITS: Record<UploadKind, number> = { thumb: THUMB_MAX_BYTES, original: MAX_UPLOAD_BYTES };

/**
 * Body: { client_id, guest_token, files: [{ kind: "original"|"thumb", type, size }] }.
 * "thumb" is omitted when the client could not compress (the original doubles as thumb).
 */
export const POST = route(async (req: NextRequest) => {
  const body = await readJson(req);
  const guestToken = requireGuestToken(body.guest_token);
  const clientId = requireUuid(body.client_id, "client_id");
  const rl = rateLimit(`upload:${guestToken}`, 120, 10 * 60_000);
  if (!rl.ok) throw tooMany(rl.retryAfterMs);

  const files = body.files;
  if (!Array.isArray(files) || files.length < 1 || files.length > 2) {
    throw new HttpProblem(400, "invalid_files", "Expected 1-2 files");
  }
  const out: UploadUrlResponse = {};
  for (const f of files as Record<string, unknown>[]) {
    const kind = f?.kind as UploadKind;
    if ((kind !== "thumb" && kind !== "original") || out[kind]) throw new HttpProblem(400, "invalid_files", "Bad file kind");
    const type = typeof f.type === "string" ? f.type.toLowerCase() : "";
    if (!isAcceptedImageType(type)) throw new HttpProblem(415, "unsupported_type", "Only photos (JPEG, PNG, WebP, HEIC, AVIF, GIF) are allowed");
    const size = f.size;
    if (typeof size !== "number" || !Number.isInteger(size) || size < 1) throw new HttpProblem(400, "invalid_size", "Bad file size");
    if (size > LIMITS[kind]) {
      throw new HttpProblem(413, "too_large", `File is too large (max ${Math.round(LIMITS[kind] / 1048576)} MB)`);
    }
    out[kind] = await presignPut(objectKey(guestToken, clientId, kind, type), type, size);
  }
  if (!out.original) throw new HttpProblem(400, "invalid_files", "An original file is required");
  return json(out);
});
