/** Small helpers shared by route handlers. */
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, verifySession } from "./admin-auth";
import { CACHE_NONE } from "./cache-headers";
import { isTransientDbError } from "./db";
import { ConflictError } from "./repo";
import { StorageConfigError, StorageUnavailableError } from "./storage";
import { MAX_JSON_BYTES, ValidationError } from "./validation";

export class HttpProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export function json(data: unknown, { status = 200, cache = CACHE_NONE }: { status?: number; cache?: string } = {}) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": cache } });
}

export function problem(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: code, message }, { status, headers: { "Cache-Control": CACHE_NONE, ...headers } });
}

export function tooMany(retryAfterMs: number): HttpProblem {
  return new HttpProblem(429, "rate_limited", "Too many requests; please wait a moment", {
    "Retry-After": String(Math.ceil(retryAfterMs / 1000)),
  });
}

/** Reads a JSON object body with a hard size cap (before parsing). */
export async function readJson(req: NextRequest, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) {
    throw new HttpProblem(415, "unsupported_media_type", "Expected application/json");
  }
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpProblem(413, "too_large", "Request body too large");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new HttpProblem(413, "too_large", "Request body too large");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpProblem(400, "bad_json", "Malformed JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpProblem(400, "bad_json", "Expected a JSON object");
  return body as Record<string, unknown>;
}

export function clientIp(req: NextRequest): string {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export function isAdmin(req: NextRequest): boolean {
  return verifySession(req.cookies.get(ADMIN_COOKIE)?.value);
}

/**
 * Admin gate. Changes also require a same-origin request: the SameSite=strict cookie
 * already stops cross-site requests; this is the second layer.
 */
export function requireAdmin(req: NextRequest): void {
  if (!isAdmin(req)) throw new HttpProblem(401, "unauthorized", "Admin login required");
  if (req.method !== "GET" && req.method !== "HEAD") requireSameOrigin(req);
}

export function requireSameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients and older browsers omit it on same-origin requests
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw new HttpProblem(403, "cross_origin", "Cross-site request refused");
  }
  // Browsers set Host themselves, so a page on another site can't make these match.
  const hosts = [req.nextUrl.host, req.headers.get("host"), req.headers.get("x-forwarded-host")?.split(",")[0]?.trim()];
  if (!hosts.includes(host)) throw new HttpProblem(403, "cross_origin", "Cross-site request refused");
}

const BUSY = { "Retry-After": "5" };

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/** Maps known errors to JSON problems; never leaks stack traces. */
export function route<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof HttpProblem) return problem(err.status, err.code, err.message, err.headers);
      if (err instanceof ValidationError) return problem(400, `invalid_${err.field}`, err.message);
      if (err instanceof ConflictError) return problem(409, "conflict", err.message);
      if (err instanceof StorageConfigError) {
        console.error("[api] storage config:", err.message);
        return problem(503, "storage_not_configured", err.message);
      }
      // Temporary trouble: 503 + Retry-After tells clients (and their queues) to try again.
      if (err instanceof StorageUnavailableError || isTransientDbError(err)) {
        console.error("[api] unavailable:", req.method, req.nextUrl.pathname, err);
        return problem(503, "unavailable", "The server is busy; please try again shortly", BUSY);
      }
      console.error("[api]", req.method, req.nextUrl.pathname, err);
      return problem(500, "server_error", "Something went wrong; please try again");
    }
  };
}
