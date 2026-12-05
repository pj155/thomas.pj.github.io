/** Input validation shared by API routes (and the client, for instant feedback). */
import { isEventId, sanitizeGuestName, weddingConfig, type EventId } from "@/config/wedding.config";

export const MESSAGE_MAX_CHARS = 1000;
export const CAPTION_MAX_CHARS = 280;
export const PAGE_DEFAULT = 30;
export const PAGE_MAX = 50;
/** Largest JSON body any public route accepts. */
export const MAX_JSON_BYTES = 8 * 1024;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

export class ValidationError extends Error {
  readonly name = "ValidationError";
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

export function requireUuid(v: unknown, field: string): string {
  if (!isUuid(v)) throw new ValidationError(field, `${field} must be a UUID`);
  return v.toLowerCase();
}

/** Identity of announcements posted from /admin; no guest may use it. */
export const COUPLE_TOKEN = "00000000-0000-4000-8000-000000000000";

export function requireGuestToken(v: unknown): string {
  const token = requireUuid(v, "guest_token");
  if (token === COUPLE_TOKEN) throw new ValidationError("guest_token", "guest_token is reserved");
  return token;
}

/** "Mathews & Sona", "sona and mathews", "Mathews-Sona"… are the couple's, not a guest's. */
export function isReservedName(name: string): boolean {
  const key = (s: string) => s.toLowerCase().replace(/\band\b/g, " ").replace(/[^\p{L}\p{N}]/gu, "");
  const { bride, groom } = weddingConfig.couple;
  return key(name) === key(groom + bride) || key(name) === key(bride + groom);
}

export function requireGuestName(v: unknown): string {
  const name = sanitizeGuestName(typeof v === "string" ? v : null);
  if (!name) throw new ValidationError("guest_name", "Please enter your name");
  if (isReservedName(name)) throw new ValidationError("guest_name", "That name is reserved for the couple; please use your own");
  return name;
}

const charCount = (s: string) => [...s].length;
/** Some visible character: a message of only spaces/zero-width characters counts as empty. */
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * Normalizes free text: drops control/bidi-override characters (keeps newlines),
 * trims, and collapses runs of blank lines. HTML is left as text; React escapes it.
 */
export function cleanText(v: unknown): string {
  if (typeof v !== "string") return "";
  return v
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F‎‏‪-‮⁦-⁩]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function requireMessageContent(v: unknown): string {
  const text = cleanText(v);
  if (!VISIBLE.test(text)) throw new ValidationError("content", "Message is empty");
  if (charCount(text) > MESSAGE_MAX_CHARS) {
    throw new ValidationError("content", `Message is longer than ${MESSAGE_MAX_CHARS} characters`);
  }
  return text;
}

export function optionalCaption(v: unknown): string | null {
  if (v == null || v === "") return null;
  const text = cleanText(v).replace(/\n+/g, " ");
  if (charCount(text) > CAPTION_MAX_CHARS) {
    throw new ValidationError("caption", `Caption is longer than ${CAPTION_MAX_CHARS} characters`);
  }
  return VISIBLE.test(text) ? text : null;
}

export function optionalEventId(v: unknown): EventId | null {
  if (v == null || v === "" || v === "all") return null;
  if (!isEventId(v)) throw new ValidationError("event_id", "Unknown event");
  return v;
}

export function parseLimit(v: string | null): number {
  const n = v === null ? PAGE_DEFAULT : Number(v);
  if (!Number.isInteger(n) || n < 1) return PAGE_DEFAULT;
  return Math.min(n, PAGE_MAX);
}

// ---------------------------------------------------------------- cursors

export interface Cursor {
  createdAt: string;
  id: string;
}

/** Opaque base64url of "created_at|id"; created_at keeps Postgres microseconds. */
export function encodeCursor(c: Cursor): string {
  const raw = `${c.createdAt}|${c.id}`;
  return typeof Buffer !== "undefined" ? Buffer.from(raw).toString("base64url") : btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCursor(v: string | null): Cursor | null {
  if (v === null || v === "") return null;
  if (v.length > 120) throw new ValidationError("cursor", "Invalid cursor");
  let raw: string;
  try {
    raw = Buffer.from(v, "base64url").toString("utf8");
  } catch {
    throw new ValidationError("cursor", "Invalid cursor");
  }
  const [createdAt, id, extra] = raw.split("|");
  if (!createdAt || !id || extra !== undefined || !TS_RE.test(createdAt) || !isUuid(id)) throw new ValidationError("cursor", "Invalid cursor");
  // The regex admits "2026-02-30"; JS would roll it to March but Postgres rejects it (a 500).
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 19) !== createdAt.slice(0, 19)) throw new ValidationError("cursor", "Invalid cursor");
  return { createdAt, id: id.toLowerCase() };
}
