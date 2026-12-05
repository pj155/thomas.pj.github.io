import type { NextRequest } from "next/server";
import { CACHE_FEED } from "@/lib/cache-headers";
import { getDb } from "@/lib/db";
import { json, readJson, route, tooMany } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { createMessage, listMessages } from "@/lib/repo";
import { decodeCursor, parseLimit, requireGuestName, requireGuestToken, requireMessageContent, requireUuid } from "@/lib/validation";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

/** Same URL for every guest, so the CDN absorbs polling: keep it free of per-user params. */
export const GET = route(async (req: NextRequest) => {
  const q = req.nextUrl.searchParams;
  const page = await listMessages(await getDb(), { cursor: decodeCursor(q.get("cursor")), limit: parseLimit(q.get("limit")) });
  return json(page, { cache: CACHE_FEED });
});

export const POST = route(async (req: NextRequest) => {
  const body = await readJson(req);
  const guestToken = requireGuestToken(body.guest_token);
  const clientId = requireUuid(body.client_id, "client_id");
  const guestName = requireGuestName(body.guest_name);
  const content = requireMessageContent(body.content);
  const rl = rateLimit(`msg:${guestToken}`, 10, 60_000);
  if (!rl.ok) throw tooMany(rl.retryAfterMs);
  const { message, created } = await createMessage(await getDb(), { clientId, guestToken, guestName, content });
  return json({ message }, { status: created ? 201 : 200 });
});
