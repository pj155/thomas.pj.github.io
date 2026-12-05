/** ADMIN_PIN gate: an HMAC-signed, expiring, httpOnly cookie. Changing the PIN logs everyone out. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "wedding_admin";
export const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

function pin(): string | null {
  const p = process.env.ADMIN_PIN;
  return p && p.length >= 4 ? p : null;
}

export function adminConfigured(): boolean {
  return pin() !== null;
}

const sha = (s: string) => createHash("sha256").update(s).digest();

export function checkPin(input: unknown): boolean {
  const p = pin();
  if (!p || typeof input !== "string") return false;
  return timingSafeEqual(sha(input), sha(p)); // equal-length digests: constant time
}

function sign(exp: number): string {
  return createHmac("sha256", `admin-session:${pin()}`).update(String(exp)).digest("base64url");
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
