import type { NextRequest } from "next/server";
import { json, requireAdmin, route } from "@/lib/http";
import { checkStorage } from "@/lib/storage";

export const maxDuration = 40;

/** POST because it writes a small test file to the bucket. */
export const POST = route(async (req: NextRequest) => {
  requireAdmin(req);
  const origin = req.headers.get("origin") ?? req.nextUrl.origin;
  const steps = await checkStorage(/^https?:\/\/[^/\s]+$/.test(origin) ? origin : null);
  return json({ ok: steps.every((s) => s.ok), steps });
});
