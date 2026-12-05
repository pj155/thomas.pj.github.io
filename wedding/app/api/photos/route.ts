import type { NextRequest } from "next/server";
import { CACHE_FEED, CACHE_NONE } from "@/lib/cache-headers";
import { getDb } from "@/lib/db";
import { HttpProblem, json, readJson, route, tooMany } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { createPhoto, listPhotos } from "@/lib/repo";
import { issuedKey, uploadExists } from "@/lib/storage";
import {
  decodeCursor, optionalCaption, optionalEventId, parseLimit, requireGuestName, requireGuestToken, requireUuid,
} from "@/lib/validation";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

export const GET = route(async (req: NextRequest) => {
  const q = req.nextUrl.searchParams;
  const mine = q.get("mine");
  const guestToken = mine ? requireUuid(mine, "mine") : null;
  const page = await listPhotos(await getDb(), {
    cursor: decodeCursor(q.get("cursor")),
    limit: parseLimit(q.get("limit")),
    eventId: optionalEventId(q.get("event")),
    guestToken,
  });
  // "My uploads" is per-guest: never put it in a shared cache.
  return json(page, { cache: guestToken ? CACHE_NONE : CACHE_FEED });
});

export const POST = route(async (req: NextRequest) => {
  const body = await readJson(req);
  const guestToken = requireGuestToken(body.guest_token);
  const clientId = requireUuid(body.client_id, "client_id");
  const guestName = requireGuestName(body.guest_name);
  const eventId = optionalEventId(body.event_id);
  const caption = optionalCaption(body.caption);
  const rl = rateLimit(`photo:${guestToken}`, 60, 60_000);
  if (!rl.ok) throw tooMany(rl.retryAfterMs);
  const thumbKey = issuedKey(body.thumb_url, guestToken, clientId);
  const originalKey = issuedKey(body.original_url, guestToken, clientId);
  if (!thumbKey || !originalKey || !originalKey.includes("/original.")) {
    throw new HttpProblem(400, "invalid_url", "Photo URLs must come from /api/upload-url");
  }
  // Never list a photo whose file isn't there (it would show as a broken tile for everyone).
  const present = await Promise.all([...new Set([thumbKey, originalKey])].map(uploadExists));
  if (present.includes(false)) throw new HttpProblem(409, "upload_missing", "This photo didn't finish uploading; please tap Retry");
  const { photo, created } = await createPhoto(await getDb(), {
    clientId,
    guestToken,
    guestName,
    eventId,
    thumbUrl: body.thumb_url as string,
    originalUrl: body.original_url as string,
    caption,
  });
  return json({ photo }, { status: created ? 201 : 200 });
});
