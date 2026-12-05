import type { NextRequest } from "next/server";
import { CACHE_FEED, CACHE_NONE } from "@/lib/cache-headers";
import { getDb } from "@/lib/db";
import { HttpProblem, json, readJson, route, tooMany } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { createPhoto, listPhotos } from "@/lib/repo";
import { isIssuedPhotoUrl } from "@/lib/storage";
import {
  decodeCursor, optionalCaption, optionalEventId, parseLimit, requireGuestName, requireUuid,
} from "@/lib/validation";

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
  const guestToken = requireUuid(body.guest_token, "guest_token");
  const clientId = requireUuid(body.client_id, "client_id");
  const rl = rateLimit(`photo:${guestToken}`, 60, 60_000);
  if (!rl.ok) throw tooMany(rl.retryAfterMs);
  if (!isIssuedPhotoUrl(body.thumb_url, guestToken, clientId) || !isIssuedPhotoUrl(body.original_url, guestToken, clientId)) {
    throw new HttpProblem(400, "invalid_url", "Photo URLs must come from /api/upload-url");
  }
  const { photo, created } = await createPhoto(await getDb(), {
    clientId,
    guestToken,
    guestName: requireGuestName(body.guest_name),
    eventId: optionalEventId(body.event_id),
    thumbUrl: body.thumb_url as string,
    originalUrl: body.original_url as string,
    caption: optionalCaption(body.caption),
  });
  return json({ photo }, { status: created ? 201 : 200 });
});
