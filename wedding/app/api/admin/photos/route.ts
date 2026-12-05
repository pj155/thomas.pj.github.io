import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { HttpProblem, json, readJson, requireAdmin, route } from "@/lib/http";
import { adminListPhotos, setPhotoHidden } from "@/lib/repo";
import { decodeCursor, parseLimit, requireUuid } from "@/lib/validation";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

export const GET = route(async (req: NextRequest) => {
  requireAdmin(req);
  const q = req.nextUrl.searchParams;
  return json(
    await adminListPhotos(await getDb(), {
      cursor: decodeCursor(q.get("cursor")),
      limit: parseLimit(q.get("limit")),
      hiddenOnly: q.get("hidden") === "1",
    }),
  );
});

/** { id, is_hidden } */
export const PATCH = route(async (req: NextRequest) => {
  requireAdmin(req);
  const body = await readJson(req);
  if (typeof body.is_hidden !== "boolean") throw new HttpProblem(400, "invalid_flags", "is_hidden must be boolean");
  const photo = await setPhotoHidden(await getDb(), requireUuid(body.id, "id"), body.is_hidden);
  if (!photo) throw new HttpProblem(404, "not_found", "Photo not found");
  return json({ photo });
});
