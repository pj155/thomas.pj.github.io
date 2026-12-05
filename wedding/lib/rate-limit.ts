/**
 * Fixed-window, in-memory limiter (per server instance: a brake, not a wall).
 * Key on guest_token, not IP: Indian mobile carriers put thousands of phones behind one CGNAT IP.
 */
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
