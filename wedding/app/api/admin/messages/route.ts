import type { NextRequest } from "next/server";
import { weddingConfig } from "@/config/wedding.config";
import { getDb } from "@/lib/db";
import { HttpProblem, json, readJson, requireAdmin, route } from "@/lib/http";
import { adminListMessages, createMessage, setMessageFlags } from "@/lib/repo";
import { decodeCursor, parseLimit, requireMessageContent, requireUuid } from "@/lib/validation";

/** Fixed identity for announcements posted from /admin. */
const COUPLE_TOKEN = "00000000-0000-4000-8000-000000000000";

export const GET = route(async (req: NextRequest) => {
  requireAdmin(req);
  const q = req.nextUrl.searchParams;
  return json(await adminListMessages(await getDb(), { cursor: decodeCursor(q.get("cursor")), limit: parseLimit(q.get("limit")) }));
});

/** Post a pinned announcement as the couple: { client_id, content }. */
export const POST = route(async (req: NextRequest) => {
  requireAdmin(req);
  const body = await readJson(req);
  const { bride, groom } = weddingConfig.couple;
  const { message } = await createMessage(await getDb(), {
    clientId: requireUuid(body.client_id, "client_id"),
    guestToken: COUPLE_TOKEN,
    guestName: `${bride} & ${groom}`,
    content: requireMessageContent(body.content),
    isPinned: true,
  });
  return json({ message }, { status: 201 });
});

/** { id, is_pinned?, is_hidden? } */
export const PATCH = route(async (req: NextRequest) => {
  requireAdmin(req);
  const body = await readJson(req);
  const flags: { is_pinned?: boolean; is_hidden?: boolean } = {};
  if (typeof body.is_pinned === "boolean") flags.is_pinned = body.is_pinned;
  if (typeof body.is_hidden === "boolean") flags.is_hidden = body.is_hidden;
  if (!Object.keys(flags).length) throw new HttpProblem(400, "invalid_flags", "Nothing to change");
  const message = await setMessageFlags(await getDb(), requireUuid(body.id, "id"), flags);
  if (!message) throw new HttpProblem(404, "not_found", "Message not found");
  return json({ message });
});
