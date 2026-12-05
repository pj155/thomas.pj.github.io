/** Dev-only upload sink for STORAGE_DRIVER=local (production PUTs go straight to R2). */
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { HttpProblem, json, route } from "@/lib/http";
import { LOCAL_UPLOAD_DIR, storageDriver, verifyLocalUpload } from "@/lib/storage";

/** A stuck call should fail fast, not hold a function (and a DB connection) for minutes. */
export const maxDuration = 15;

type Ctx = { params: Promise<{ key: string[] }> };

export const PUT = route<Ctx>(async (req, { params }) => {
  if (storageDriver() !== "local") throw new HttpProblem(404, "not_found", "Not found");
  const key = (await params).key.join("/");
  const v = verifyLocalUpload(key, req.nextUrl.searchParams);
  if (!v.ok) throw new HttpProblem(403, "forbidden", `Upload URL rejected: ${v.reason}`);
  if ((req.headers.get("content-type") ?? "").toLowerCase() !== v.type) {
    throw new HttpProblem(403, "forbidden", "Content-Type does not match the signed type");
  }
  // Like R2 with a signed Content-Length: the body must be exactly the approved size.
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length !== v.size) throw new HttpProblem(403, "forbidden", "Body size does not match the signed size");
  const file = path.join(LOCAL_UPLOAD_DIR, key);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tmp, buf);
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
  return json({ ok: true });
});
