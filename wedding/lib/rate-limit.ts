/**
 * Fixed-window, in-memory limiter (per server instance: a brake, not a wall).
 * Key on guest_token, not IP: Indian mobile carriers put thousands of phones behind one CGNAT IP.
 */
import type { Db } from "./db";

const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfterMs: number } {
  if (buckets.size > 50_000) for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  return { ok: b.count <= limit, retryAfterMs: b.count <= limit ? 0 : b.resetAt - now };
}

export function resetRateLimits(): void {
  buckets.clear();
}

// ---------------------------------------------------------------- shared (database) counters

const windowStart = (windowMs: number, now: number) => Math.floor(now / windowMs) * windowMs;

/**
 * Counts one hit in a fixed window shared by every server instance; returns the new count.
 * For limits that must hold across instances (admin login), not for hot guest paths.
 */
export async function dbHit(db: Db, key: string, windowMs: number, now = Date.now()): Promise<number> {
  const start = windowStart(windowMs, now);
  const [row] = await db.query<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, to_timestamp($2::double precision / 1000), 1)
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [key, start],
  );
  // Housekeeping, now and then: old windows are never read again.
  if (Math.random() < 0.02) void db.query(`delete from rate_limits where window_start < now() - interval '1 day'`).catch(() => {});
  return Number(row?.count ?? 1);
}

/** Current count in the window, without adding a hit. */
export async function dbCount(db: Db, key: string, windowMs: number, now = Date.now()): Promise<number> {
  const [row] = await db.query<{ count: number }>(
    `select count from rate_limits where key = $1 and window_start = to_timestamp($2::double precision / 1000)`,
    [key, windowStart(windowMs, now)],
  );
  return Number(row?.count ?? 0);
}

export function windowRetryAfterMs(windowMs: number, now = Date.now()): number {
  return windowStart(windowMs, now) + windowMs - now;
}
