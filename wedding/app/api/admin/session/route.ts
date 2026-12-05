import type { NextRequest } from "next/server";
import { ADMIN_COOKIE, ADMIN_SESSION_SECONDS, adminConfigured, checkPin, createSession } from "@/lib/admin-auth";
import { HttpProblem, clientIp, isAdmin, json, readJson, route, tooMany } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const GET = route(async (req: NextRequest) => json({ admin: isAdmin(req), configured: adminConfigured() }));

/** Login: { pin }. 8 tries per 15 min per IP (admins are few; guessers are slowed). */
export const POST = route(async (req: NextRequest) => {
  if (!adminConfigured()) throw new HttpProblem(503, "admin_disabled", "ADMIN_PIN is not configured");
  const rl = rateLimit(`admin-login:${clientIp(req)}`, 8, 15 * 60_000);
  if (!rl.ok) throw tooMany(rl.retryAfterMs);
  const body = await readJson(req, 512);
  if (!checkPin(body.pin)) throw new HttpProblem(401, "wrong_pin", "Wrong PIN");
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
