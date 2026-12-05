/**
 * ADMIN_PIN gate: an HMAC-signed, expiring, httpOnly cookie. Changing the PIN logs everyone out.
 * The signing key mixes in a server-only secret, so a copied cookie can't be used to
 * guess the PIN offline (a 6-digit PIN alone is a million HMACs: under a second).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "wedding_admin";
export const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

function pin(): string | null {
  const p = process.env.ADMIN_PIN?.trim();
  return p && p.length >= 4 ? p : null;
}

/** True for PINs a determined guesser could get through even with the login limits. */
export function adminPinIsWeak(): boolean {
  const p = pin();
  return !!p && (p.length < 8 || /^\d+$/.test(p) && p.length < 10);
}

/** ADMIN_SESSION_SECRET if set; otherwise the database URL (it holds the DB password). */
function sessionKey(): string {
  const secret = process.env.ADMIN_SESSION_SECRET ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? "";
  return createHash("sha256").update(`admin-session\0${secret}\0${pin()}`).digest("hex");
}

export function adminConfigured(): boolean {
  return pin() !== null;
}

const sha = (s: string) => createHash("sha256").update(s).digest();

export function checkPin(input: unknown): boolean {
  const p = pin();
  if (!p || typeof input !== "string") return false;
  return timingSafeEqual(sha(input.trim()), sha(p)); // equal-length digests: constant time
}

function sign(exp: number): string {
  return createHmac("sha256", sessionKey()).update(String(exp)).digest("base64url");
}

export function createSession(now = Date.now()): string {
  const exp = Math.floor(now / 1000) + ADMIN_SESSION_SECONDS;
  return `${exp}.${sign(exp)}`;
}

export function verifySession(token: string | undefined, now = Date.now()): boolean {
  if (!pin() || !token) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || exp < now / 1000 || !sig) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(exp));
  return a.length === b.length && timingSafeEqual(a, b);
}
