import type { NextRequest } from "next/server";
import { ADMIN_COOKIE, ADMIN_SESSION_SECONDS, adminConfigured, adminPinIsWeak, checkPin, createSession } from "@/lib/admin-auth";
import { getDb } from "@/lib/db";
import { HttpProblem, clientIp, isAdmin, json, readJson, requireSameOrigin, route, tooMany } from "@/lib/http";
import { dbCount, dbHit, windowRetryAfterMs } from "@/lib/rate-limit";

export const maxDuration = 15;

const WINDOW_MS = 15 * 60_000;
/** Per IP: an admin fumbling the PIN is fine; a guesser is slowed. */
const PER_IP = 8;
/** All IPs together: wrong PINs before login pauses for everyone (stops guessing from many IPs). */
const GLOBAL_FAILURES = 50;

export const GET = route(async (req: NextRequest) => {
  const admin = isAdmin(req);
  return json({ admin, configured: adminConfigured(), ...(admin ? { weakPin: adminPinIsWeak() } : {}) });
});

/** Login: { pin }. Limits are kept in the database, so they hold across every server instance. */
export const POST = route(async (req: NextRequest) => {
  if (!adminConfigured()) throw new HttpProblem(503, "admin_disabled", "ADMIN_PIN is not configured");
  requireSameOrigin(req);
  const db = await getDb();
  if ((await dbCount(db, "admin-login-failures", WINDOW_MS)) >= GLOBAL_FAILURES) throw tooMany(windowRetryAfterMs(WINDOW_MS));
  if ((await dbHit(db, `admin-login:${clientIp(req)}`, WINDOW_MS)) > PER_IP) throw tooMany(windowRetryAfterMs(WINDOW_MS));
  const body = await readJson(req, 512);
  if (!checkPin(body.pin)) {
    await dbHit(db, "admin-login-failures", WINDOW_MS);
    throw new HttpProblem(401, "wrong_pin", "Wrong PIN");
  }
  const res = json({ admin: true });
  res.cookies.set(ADMIN_COOKIE, createSession(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && req.nextUrl.protocol === "https:",
    sameSite: "strict",
    path: "/",
    maxAge: ADMIN_SESSION_SECONDS,
  });
  return res;
});

export const DELETE = route(async () => {
  const res = json({ admin: false });
  res.cookies.delete(ADMIN_COOKIE);
  return res;
});
