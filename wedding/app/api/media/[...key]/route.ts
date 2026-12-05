/** Dev-only media server for STORAGE_DRIVER=local (production serves from the R2 custom domain). */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { CACHE_IMMUTABLE } from "@/lib/cache-headers";
import { HttpProblem, route } from "@/lib/http";
import { KEY_RE, LOCAL_UPLOAD_DIR, MIME_BY_EXT, storageDriver } from "@/lib/storage";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

type Ctx = { params: Promise<{ key: string[] }> };

export const GET = route<Ctx>(async (_req: NextRequest, { params }) => {
  if (storageDriver() !== "local") throw new HttpProblem(404, "not_found", "Not found");
  const key = (await params).key.join("/");
  if (!KEY_RE.test(key)) throw new HttpProblem(404, "not_found", "Not found");
  const data = await readFile(path.join(LOCAL_UPLOAD_DIR, key)).catch(() => null);
  if (!data) throw new HttpProblem(404, "not_found", "Not found");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": MIME_BY_EXT[key.split(".").pop()!] ?? "application/octet-stream",
      "Cache-Control": CACHE_IMMUTABLE,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
});
