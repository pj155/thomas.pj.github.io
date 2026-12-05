import { getDb } from "@/lib/db";
import { json, route } from "@/lib/http";
import { storageProblem } from "@/lib/storage";

export const maxDuration = 15;

/**
 * For uptime monitors: 200 when the database answers and photo storage is configured,
 * 503 otherwise. Reveals no setting names (the admin Setup check does that).
 */
export const GET = route(async () => {
  const started = Date.now();
  const db = await getDb()
    .then((d) => d.query("select 1"))
    .then(() => "ok", () => "unavailable");
  const storage = storageProblem() ? "not_configured" : "ok";
  const ok = db === "ok" && storage === "ok";
  return json({ ok, db, storage, ms: Date.now() - started }, { status: ok ? 200 : 503 });
});
