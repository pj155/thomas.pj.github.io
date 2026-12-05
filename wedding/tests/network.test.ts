import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AbortedError, HttpError, NetworkError, RetryQueue, TimeoutError, backoffDelay, connection,
  describeError, parseRetryAfter, resilientFetch, type KeyValueStorage,
} from "@/lib/network";

const ok = (body = "{}") => new Response(body, { status: 200 });
const status = (s: number, headers?: HeadersInit) => new Response("err", { status: s, headers });
/** fetch that hangs until aborted, like a dead cell tower. */
const hang: typeof fetch = (_i, init) =>
  new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
const fast = { baseDelayMs: 1, maxDelayMs: 5 };

function memStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

beforeEach(() => connection.reset());

describe("backoff", () => {
  it("grows exponentially, is capped, and keeps at least half the step", () => {
    expect(backoffDelay(0, 500, 15_000, () => 0)).toBe(250);
    expect(backoffDelay(3, 500, 15_000, () => 1)).toBe(4000);
    expect(backoffDelay(20, 500, 15_000, () => 1)).toBe(15_000);
  });
  it("parses Retry-After seconds and dates", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(parseRetryAfter("soon")).toBeUndefined();
  });
});

describe("resilientFetch", () => {
  it("retries 503s then succeeds", async () => {
    const f = vi.fn().mockResolvedValueOnce(status(503)).mockResolvedValueOnce(status(502)).mockResolvedValue(ok());
    const res = await resilientFetch("/x", undefined, { ...fast, fetchImpl: f });
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("does not retry 4xx", async () => {
    const f = vi.fn().mockResolvedValue(status(413));
    await expect(resilientFetch("/x", undefined, { ...fast, fetchImpl: f })).rejects.toMatchObject({ status: 413 });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("times out each attempt and gives up with TimeoutError", async () => {
    const f = vi.fn(hang);
    await expect(resilientFetch("/x", undefined, { ...fast, timeoutMs: 20, retries: 2, fetchImpl: f })).rejects.toBeInstanceOf(TimeoutError);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("wraps network failures and retries them", async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(ok());
    await expect(resilientFetch("/x", undefined, { ...fast, fetchImpl: f })).resolves.toBeInstanceOf(Response);
    const g = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(resilientFetch("/x", undefined, { ...fast, retries: 1, fetchImpl: g })).rejects.toBeInstanceOf(NetworkError);
  });
  it("does not blindly retry POST without Idempotency-Key", async () => {
    const f = vi.fn().mockResolvedValue(status(503));
    await expect(resilientFetch("/x", { method: "POST" }, { ...fast, fetchImpl: f })).rejects.toBeInstanceOf(HttpError);
    expect(f).toHaveBeenCalledTimes(1);
    const g = vi.fn().mockResolvedValueOnce(status(503)).mockResolvedValue(ok());
    await resilientFetch("/x", { method: "POST", headers: { "Idempotency-Key": "k" } }, { ...fast, fetchImpl: g });
    expect(g).toHaveBeenCalledTimes(2);
  });
  it("honours Retry-After (capped by maxDelayMs)", async () => {
    const delays: number[] = [];
    const f = vi.fn().mockResolvedValueOnce(status(429, { "Retry-After": "1" })).mockResolvedValue(ok());
    await resilientFetch("/x", undefined, { baseDelayMs: 1, maxDelayMs: 30, fetchImpl: f, onRetry: (i) => delays.push(i.delayMs) });
    expect(delays).toEqual([30]);
  });
  it("aborts during backoff via outer signal", async () => {
    const ctrl = new AbortController();
    const f = vi.fn().mockResolvedValue(status(503));
    const p = resilientFetch("/x", undefined, { baseDelayMs: 10_000, maxDelayMs: 10_000, signal: ctrl.signal, fetchImpl: f });
    setTimeout(() => ctrl.abort(), 10);
    await expect(p).rejects.toBeInstanceOf(AbortedError);
  });
  it("marks the connection offline after repeated network failures, online on recovery", async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError()).mockRejectedValueOnce(new TypeError())
      .mockRejectedValueOnce(new TypeError()).mockResolvedValue(ok());
    const seen = new Set<string>();
    const unsub = connection.subscribe(() => seen.add(connection.getSnapshot().status));
    await resilientFetch("/x", undefined, { ...fast, fetchImpl: f });
    unsub();
    expect(seen.has("offline")).toBe(true);
    expect(connection.getSnapshot().status).toBe("online");
  });
  it("any answer from the server clears 'offline', even a first-try success or an HTTP error", async () => {
    for (let i = 0; i < 3; i++) connection.reportFailure();
    expect(connection.getSnapshot().status).toBe("offline");
    await resilientFetch("/x", undefined, { ...fast, fetchImpl: vi.fn().mockResolvedValue(ok()) });
    expect(connection.getSnapshot().status).toBe("online");
    for (let i = 0; i < 3; i++) connection.reportFailure();
    const notFound = vi.fn().mockResolvedValue(new Response("{}", { status: 404 }));
    await expect(resilientFetch("/x", undefined, { ...fast, fetchImpl: notFound })).rejects.toBeInstanceOf(HttpError);
    expect(connection.getSnapshot().status).toBe("online");
  });
  it("can name the unreachable host instead of 'No connection'", () => {
    expect(describeError(new NetworkError())).toBe("No connection");
    expect(describeError(new NetworkError(undefined, "Couldn't reach photo storage"))).toBe("Couldn't reach photo storage");
  });
});

describe("RetryQueue", () => {
  const make = (storage = memStorage(), online = { v: true }) => {
    let t = 1_000;
    const q = new RetryQueue({ storage, now: () => t, random: () => 0, baseDelayMs: 100, isOnline: () => online.v });
    return { q, storage, online, advance: (ms: number) => (t += ms) };
  };

  it("persists items and survives a reload (new instance)", () => {
    const { q, storage } = make();
    q.enqueue("msg", { text: "hi" }, "id-1");
    const reloaded = new RetryQueue({ storage });
    expect(reloaded.list().map((i) => i.id)).toEqual(["id-1"]);
  });
  it("dedupes by id", () => {
    const { q } = make();
    q.enqueue("msg", 1, "a");
    q.enqueue("msg", 1, "a");
    expect(q.size).toBe(1);
  });
  it("holds items while offline, flushes in FIFO order when back online", async () => {
    const online = { v: false };
    const { q } = make(memStorage(), online);
    const sent: string[] = [];
    q.register<string>("msg", async (p) => void sent.push(p));
    q.enqueue("msg", "first");
    q.enqueue("msg", "second");
    expect(await q.flush()).toMatchObject({ sent: 0, deferred: 2 });
    online.v = true;
    expect(await q.flush()).toMatchObject({ sent: 2 });
    expect(sent).toEqual(["first", "second"]);
    expect(q.size).toBe(0);
  });
  it("backs off after a transient failure and stops the pass on network errors", async () => {
    const { q, advance } = make();
    const handler = vi.fn().mockRejectedValueOnce(new NetworkError()).mockResolvedValue(undefined);
    q.register("msg", handler);
    q.enqueue("msg", 1, "a");
    q.enqueue("msg", 2, "b");
    expect(await q.flush()).toMatchObject({ sent: 0 });
    expect(handler).toHaveBeenCalledTimes(1); // didn't hammer "b" while offline
    expect(q.list()[0]).toMatchObject({ attempts: 1, nextAttemptAt: 1_050 });
    advance(100);
    expect(await q.flush()).toMatchObject({ sent: 2 });
  });
  it("marks permanent 4xx failures dead, keeps them, and can revive them", async () => {
    const { q } = make();
    const handler = vi.fn().mockRejectedValueOnce(new HttpError(413, "too big")).mockResolvedValue(undefined);
    q.register("photo", handler);
    q.enqueue("photo", {}, "p");
    expect(await q.flush()).toMatchObject({ dead: 1 });
    expect(q.list()[0]).toMatchObject({ dead: true, lastError: "HTTP 413" });
    expect(q.pendingCount).toBe(0);
    q.retry("p");
    expect(await q.flush()).toMatchObject({ sent: 1 });
  });
  it("single-flights concurrent flushes", async () => {
    const { q } = make();
    const handler = vi.fn(async () => {});
    q.register("msg", handler);
    q.enqueue("msg", 1);
    await Promise.all([q.flush(), q.flush(), q.flush()]);
    expect(handler).toHaveBeenCalledTimes(1);
  });
  it("tolerates corrupt storage and a throwing setItem (quota)", () => {
    const storage = memStorage();
    storage.data.set("wedding:queue:v1", "{not json");
    const q = new RetryQueue({ storage });
    expect(q.size).toBe(0);
    storage.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    expect(() => q.enqueue("msg", 1)).not.toThrow();
    expect(q.size).toBe(1);
  });
  it("reports queued items to the connection store", () => {
    const { q } = make();
    q.enqueue("msg", 1);
    expect(connection.getSnapshot()).toEqual({ status: "retrying", queued: 1 });
  });
});
