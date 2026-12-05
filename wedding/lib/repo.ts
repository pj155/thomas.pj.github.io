/** All SQL. Feeds use keyset pagination on (created_at, id); never OFFSET. */
import type { EventId } from "@/config/wedding.config";
import type { Db } from "./db";
import type { AdminMessage, AdminPhoto, Message, MessagePage, Page, Photo } from "./types";
import { COUPLE_TOKEN, encodeCursor, type Cursor } from "./validation";

const TS = `to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at`;
/** is_official: posted by the couple from /admin (guests can't use that token or name). */
const MSG_COLS = `id, client_id, guest_name, content, is_pinned, (guest_token = '${COUPLE_TOKEN}') as is_official, ${TS}`;
const PHOTO_COLS = `id, client_id, guest_name, event_id, thumb_url, original_url, caption, ${TS}`;
const MAX_PINNED = 10;

export class ConflictError extends Error {
  readonly name = "ConflictError";
}

interface ListArgs {
  cursor: Cursor | null;
  limit: number;
}

/** Builds WHERE from conditions, appending the keyset condition. */
function keyset(conds: string[], params: unknown[], cursor: Cursor | null): string {
  const all = [...conds];
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    all.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  return all.length ? `where ${all.join(" and ")}` : "";
}

function toPage<T extends { id: string; created_at: string }>(rows: T[], limit: number): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.created_at, id: last.id }) : null,
  };
}

// ---------------------------------------------------------------- messages

export async function listMessages(db: Db, { cursor, limit }: ListArgs): Promise<MessagePage> {
  const params: unknown[] = [];
  const where = keyset(["not is_hidden"], params, cursor);
  params.push(limit + 1);
  const rows = await db.query<Message>(
    `select ${MSG_COLS} from messages ${where} order by created_at desc, id desc limit $${params.length}`,
    params,
  );
  const page: MessagePage = toPage(rows, limit);
  if (!cursor) {
    page.pinned = await db.query<Message>(
      `select ${MSG_COLS} from messages where is_pinned and not is_hidden order by created_at desc, id desc limit ${MAX_PINNED}`,
    );
  }
  return page;
}

export interface NewMessage {
  clientId: string;
  guestName: string;
  guestToken: string;
  content: string;
  isPinned?: boolean;
}

/** Idempotent on client_id: a retried POST returns the original row. */
export async function createMessage(db: Db, m: NewMessage): Promise<{ message: Message; created: boolean }> {
  const [row] = await db.query<Message>(
    `insert into messages (client_id, guest_name, guest_token, content, is_pinned)
     values ($1, $2, $3, $4, $5) on conflict (client_id) do nothing returning ${MSG_COLS}`,
    [m.clientId, m.guestName, m.guestToken, m.content, m.isPinned ?? false],
  );
  if (row) return { message: row, created: true };
  const [existing] = await db.query<Message & { guest_token: string }>(
    `select ${MSG_COLS}, guest_token from messages where client_id = $1`,
    [m.clientId],
  );
  if (!existing || existing.guest_token !== m.guestToken) throw new ConflictError("client_id already used");
  const { guest_token: _omit, ...message } = existing;
  return { message, created: false };
}

// ---------------------------------------------------------------- photos

export interface PhotoFilter extends ListArgs {
  eventId?: EventId | null;
  guestToken?: string | null;
}

export async function listPhotos(db: Db, { cursor, limit, eventId, guestToken }: PhotoFilter): Promise<Page<Photo>> {
  const params: unknown[] = [];
  const conds = ["not is_hidden"];
  if (eventId) conds.push(`event_id = $${params.push(eventId)}`);
  if (guestToken) conds.push(`guest_token = $${params.push(guestToken)}`);
  const where = keyset(conds, params, cursor);
  params.push(limit + 1);
  const rows = await db.query<Photo>(
    `select ${PHOTO_COLS} from photos ${where} order by created_at desc, id desc limit $${params.length}`,
    params,
  );
  return toPage(rows, limit);
}

export interface NewPhoto {
  clientId: string;
  guestName: string;
  guestToken: string;
  eventId: EventId | null;
  thumbUrl: string;
  originalUrl: string;
  caption: string | null;
}

export async function createPhoto(db: Db, p: NewPhoto): Promise<{ photo: Photo; created: boolean }> {
  const [row] = await db.query<Photo>(
    `insert into photos (client_id, guest_name, guest_token, event_id, thumb_url, original_url, caption)
     values ($1, $2, $3, $4, $5, $6, $7) on conflict (client_id) do nothing returning ${PHOTO_COLS}`,
    [p.clientId, p.guestName, p.guestToken, p.eventId, p.thumbUrl, p.originalUrl, p.caption],
  );
  if (row) return { photo: row, created: true };
  const [existing] = await db.query<Photo & { guest_token: string }>(
    `select ${PHOTO_COLS}, guest_token from photos where client_id = $1`,
    [p.clientId],
  );
  if (!existing || existing.guest_token !== p.guestToken) throw new ConflictError("client_id already used");
  const { guest_token: _omit, ...photo } = existing;
  return { photo, created: false };
}

// ---------------------------------------------------------------- admin

export async function adminListMessages(db: Db, { cursor, limit }: ListArgs): Promise<Page<AdminMessage>> {
  const params: unknown[] = [];
  const where = keyset([], params, cursor);
  params.push(limit + 1);
  const rows = await db.query<AdminMessage>(
    `select ${MSG_COLS}, is_hidden from messages ${where} order by created_at desc, id desc limit $${params.length}`,
    params,
  );
  return toPage(rows, limit);
}

export async function adminListPhotos(
  db: Db,
  { cursor, limit, hiddenOnly }: ListArgs & { hiddenOnly?: boolean },
): Promise<Page<AdminPhoto>> {
  const params: unknown[] = [];
  const where = keyset(hiddenOnly ? ["is_hidden"] : [], params, cursor);
  params.push(limit + 1);
  const rows = await db.query<AdminPhoto>(
    `select ${PHOTO_COLS}, is_hidden from photos ${where} order by created_at desc, id desc limit $${params.length}`,
    params,
  );
  return toPage(rows, limit);
}

export async function setMessageFlags(
  db: Db,
  id: string,
  flags: { is_pinned?: boolean; is_hidden?: boolean },
): Promise<AdminMessage | null> {
  const [row] = await db.query<AdminMessage>(
    `update messages set is_pinned = coalesce($2, is_pinned), is_hidden = coalesce($3, is_hidden)
     where id = $1 returning ${MSG_COLS}, is_hidden`,
    [id, flags.is_pinned ?? null, flags.is_hidden ?? null],
  );
  return row ?? null;
}

export async function setPhotoHidden(db: Db, id: string, hidden: boolean): Promise<AdminPhoto | null> {
  const [row] = await db.query<AdminPhoto>(
    `update photos set is_hidden = $2 where id = $1 returning ${PHOTO_COLS}, is_hidden`,
    [id, hidden],
  );
  return row ?? null;
}

/** Visible photos, oldest first, for the couple's download manifest. */
export async function exportPhotos(db: Db): Promise<Photo[]> {
  return db.query<Photo>(`select ${PHOTO_COLS} from photos where not is_hidden order by created_at asc, id asc`);
}
