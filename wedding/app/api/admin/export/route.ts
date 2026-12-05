import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, route } from "@/lib/http";
import { exportPhotos } from "@/lib/repo";
import { CACHE_NONE } from "@/lib/cache-headers";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

/** Photo manifest: ?format=json (default) | csv | urls (one original URL per line). */
export const GET = route(async (req: NextRequest) => {
  requireAdmin(req);
  const origin = req.nextUrl.origin;
  const abs = (u: string) => (u.startsWith("/") ? origin + u : u);
  const photos = (await exportPhotos(await getDb())).map((p) => ({ ...p, thumb_url: abs(p.thumb_url), original_url: abs(p.original_url) }));
  const format = req.nextUrl.searchParams.get("format") ?? "json";
  const stamp = new Date().toISOString().slice(0, 10);

  let body: string;
  let type: string;
  if (format === "csv") {
    // Leading quote/=+-@ neutralized so spreadsheet apps don't run guest captions as formulas.
    const cell = (v: unknown) => {
      const s = String(v ?? "").replace(/^([=+\-@\t\r])/, "'$1");
      return `"${s.replace(/"/g, '""')}"`;
    };
    const cols = ["created_at", "event_id", "guest_name", "caption", "original_url", "thumb_url", "id"] as const;
    body = [cols.join(","), ...photos.map((p) => cols.map((c) => cell(p[c])).join(","))].join("\r\n");
    type = "text/csv; charset=utf-8";
  } else if (format === "urls") {
    body = photos.map((p) => p.original_url).join("\n");
    type = "text/plain; charset=utf-8";
  } else {
    body = JSON.stringify({ exported_at: new Date().toISOString(), count: photos.length, photos }, null, 2);
    type = "application/json";
  }
  const ext = format === "csv" ? "csv" : format === "urls" ? "txt" : "json";
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="wedding-photos-${stamp}.${ext}"`,
      "Cache-Control": CACHE_NONE,
    },
  });
});
