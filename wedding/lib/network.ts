/**
 * Network resilience for flaky mobile data:
 *  - resilientFetch: per-attempt timeout, exponential backoff with jitter, Retry-After
 *  - connection: online/offline/retrying store (useSyncExternalStore-compatible)
 *  - RetryQueue: localStorage-backed queue that survives drops and reloads
 */

// ---------------------------------------------------------------- errors

export class HttpError extends Error {
  readonly name = "HttpError";
  constructor(
    readonly status: number,
    readonly body: string,
    readonly retryAfterMs?: number,
  ) {
    super(`HTTP ${status}`);
  }
}
export class TimeoutError extends Error {
  readonly name = "TimeoutError";
  constructor(readonly timeoutMs: number) {
    super(`Request timed out after ${timeoutMs}ms`);
  }
}
export class NetworkError extends Error {
  readonly name = "NetworkError";
  /** `description` replaces "No connection" in the UI, e.g. to name which host failed. */
  constructor(
    readonly cause?: unknown,
    readonly description?: string,
  ) {
    super("Network request failed");
  }
}
/** Retrying can never succeed (e.g. the queued file's bytes are gone). */
export class PermanentError extends Error {
  readonly name = "PermanentError";
}
export class AbortedError extends Error {
  readonly name = "AbortedError";
  constructor() {
    super("Request aborted");
  }
}

export function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

export function isRetryable(err: unknown): boolean {
  if (err instanceof TimeoutError || err instanceof NetworkError) return true;
  return err instanceof HttpError && isRetryableStatus(err.status);
}

/** 4xx other than 408/429: retrying will never help (bad MIME, too large, invalid). */
export function isPermanent(err: unknown): boolean {
  if (err instanceof PermanentError) return true;
  return err instanceof HttpError && !isRetryableStatus(err.status);
}

/** Human-readable reason, preferring the API's JSON { message }. */
export function describeError(err: unknown): string {
  if (err instanceof HttpError) {
    try {
      const msg = (JSON.parse(err.body) as { message?: unknown }).message;
      if (typeof msg === "string" && msg) return msg;
    } catch {
      /* not JSON */
    }
    return err.message;
  }
  if (err instanceof NetworkError) return err.description ?? "No connection";
  if (err instanceof TimeoutError) return "Connection timed out";
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------- backoff

/** "Equal jitter": half the exponential step guaranteed, half random. Spreads 10k phones out. */
export function backoffDelay(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number = Math.random,
): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
  return Math.round(exp / 2 + random() * (exp / 2));
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortedError());
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new AbortedError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// ---------------------------------------------------------------- fetch

export interface ResilientFetchOptions {
  /** Per attempt. Default 10s; use longer for uploads. */
  timeoutMs?: number;
  /** Extra attempts after the first. Default 3. */
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Cancels the whole operation, including backoff waits. */
  signal?: AbortSignal;
  /**
   * Retry POST/PATCH/DELETE without an Idempotency-Key header. Off by default:
   * a timed-out POST may have reached the server, so a blind retry can duplicate.
   */
  retryNonIdempotent?: boolean;
  onRetry?: (info: { attempt: number; error: unknown; delayMs: number }) => void;
  fetchImpl?: typeof fetch;
  random?: () => number;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS", "PUT"]);

function canRetryMethod(init: RequestInit | undefined, opts: ResilientFetchOptions): boolean {
  const method = (init?.method ?? "GET").toUpperCase();
  if (SAFE_METHODS.has(method) || opts.retryNonIdempotent) return true;
  return new Headers(init?.headers).has("Idempotency-Key");
}

async function attemptFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
  outer: AbortSignal | undefined,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (outer?.aborted) throw new AbortedError();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onOuterAbort = () => controller.abort();
  outer?.addEventListener("abort", onOuterAbort, { once: true });
  try {
    const res = await fetchImpl(input, { ...init, signal: controller.signal });
    if (res.ok) return res;
    const body = await res.text().catch(() => "");
    throw new HttpError(res.status, body.slice(0, 500), parseRetryAfter(res.headers.get("Retry-After")));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (timedOut) throw new TimeoutError(timeoutMs);
    if (outer?.aborted) throw new AbortedError();
    throw new NetworkError(err);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onOuterAbort);
  }
}

/**
 * fetch() that never hangs and rides out short drops. Resolves only with a 2xx
 * Response; otherwise throws HttpError | TimeoutError | NetworkError | AbortedError.
 */
export async function resilientFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  opts: ResilientFetchOptions = {},
): Promise<Response> {
  const {
    timeoutMs = 10_000,
    retries = 3,
    baseDelayMs = 500,
    maxDelayMs = 15_000,
    signal,
    fetchImpl = globalThis.fetch.bind(globalThis),
    random = Math.random,
  } = opts;
  const retryAllowed = canRetryMethod(init, opts);

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await attemptFetch(input, init, timeoutMs, signal, fetchImpl);
      connection.reportRecovered();
      return res;
    } catch (error) {
      if (error instanceof TimeoutError || error instanceof NetworkError) connection.reportFailure();
      else if (error instanceof HttpError) connection.reportRecovered();
      if (!retryAllowed || attempt >= retries || !isRetryable(error)) throw error;
      const backoff = backoffDelay(attempt, baseDelayMs, maxDelayMs, random);
      const delayMs =
        error instanceof HttpError && error.retryAfterMs !== undefined
          ? Math.min(maxDelayMs, Math.max(backoff, error.retryAfterMs))
          : backoff;
      opts.onRetry?.({ attempt: attempt + 1, error, delayMs });
      connection.beginRetry();
      try {
        await sleep(delayMs, signal);
      } finally {
        connection.endRetry();
      }
    }
  }
}

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  opts?: ResilientFetchOptions,
): Promise<T> {
  const res = await resilientFetch(input, init, opts);
  return (await res.json()) as T;
}

// ---------------------------------------------------------------- connection state

export type ConnectionStatus = "online" | "offline" | "retrying";
export interface ConnectionSnapshot {
  status: ConnectionStatus;
  /** Items waiting in RetryQueue(s). */
  queued: number;
}

type Listener = () => void;

/**
 * navigator.onLine is optimistic on weak cell towers (it only knows the radio is up),
 * so recent request failures also count as "offline" until a request succeeds.
 */
class ConnectionStore {
  private listeners = new Set<Listener>();
  private browserOnline = true;
  private failedSinceSuccess = 0;
  private retrying = 0;
  private queuedBySource = new Map<string, number>();
  private queued = 0;
  private snapshot: ConnectionSnapshot = { status: "online", queued: 0 };
  private attached = false;
  static readonly SERVER_SNAPSHOT: ConnectionSnapshot = { status: "online", queued: 0 };

  subscribe = (fn: Listener): (() => void) => {
    this.attach();
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): ConnectionSnapshot => this.snapshot;
  getServerSnapshot = (): ConnectionSnapshot => ConnectionStore.SERVER_SNAPSHOT;

  isOnline(): boolean {
    return this.snapshot.status !== "offline";
  }

  reportFailure(): void {
    this.failedSinceSuccess++;
    this.update();
  }
  reportRecovered(): void {
    if (this.failedSinceSuccess === 0) return;
    this.failedSinceSuccess = 0;
    this.update();
  }
  beginRetry(): void {
    this.retrying++;
    this.update();
  }
  endRetry(): void {
    this.retrying = Math.max(0, this.retrying - 1);
    this.update();
  }
  /** Each RetryQueue reports under its own storage key; the pill shows the sum. */
  setQueued(n: number, source = "default"): void {
    this.queuedBySource.set(source, n);
    this.queued = [...this.queuedBySource.values()].reduce((a, b) => a + b, 0);
    this.update();
  }
  /** Test hook. */
  reset(): void {
    this.browserOnline = true;
    this.failedSinceSuccess = this.retrying = this.queued = 0;
    this.queuedBySource.clear();
    this.update();
  }
  setBrowserOnline(online: boolean): void {
    this.browserOnline = online;
    if (online) this.failedSinceSuccess = 0;
    this.update();
  }

  private attach(): void {
    if (this.attached || typeof window === "undefined") return;
    this.attached = true;
    this.browserOnline = navigator.onLine;
    window.addEventListener("online", () => this.setBrowserOnline(true));
    window.addEventListener("offline", () => this.setBrowserOnline(false));
    this.update();
  }

  private update(): void {
    // 3 consecutive network failures with no success = effectively offline.
    const status: ConnectionStatus =
      !this.browserOnline || this.failedSinceSuccess >= 3
        ? "offline"
        : this.retrying > 0 || this.queued > 0
          ? "retrying"
          : "online";
    if (status === this.snapshot.status && this.queued === this.snapshot.queued) return;
    this.snapshot = { status, queued: this.queued };
    this.listeners.forEach((fn) => fn());
  }
}

export const connection = new ConnectionStore();

// ---------------------------------------------------------------- storage

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage when usable (it throws in some private modes / when full), else memory. */
export function safeStorage(): KeyValueStorage {
  try {
    const ls = globalThis.localStorage;
    const probe = "__wedding_probe__";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    return ls;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => void mem.set(k, v),
      removeItem: (k) => void mem.delete(k),
    };
  }
}

// ---------------------------------------------------------------- retry queue

export interface QueueItem<P = unknown> {
  /** Also the idempotency key / client_id sent to the server. */
  id: string;
  kind: string;
  payload: P;
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
  /** Set when retrying cannot help (4xx) or attempts ran out; kept for the UI to show/retry. */
  dead?: boolean;
  lastError?: string;
}

export type QueueHandler<P = unknown> = (payload: P, item: QueueItem<P>) => Promise<void>;

export interface RetryQueueOptions {
  storageKey?: string;
  storage?: KeyValueStorage;
  maxItems?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Background flush interval while started. */
  pollMs?: number;
  now?: () => number;
  random?: () => number;
  isOnline?: () => boolean;
  /** Report queue size to the connection store (default true). */
  reportToConnection?: boolean;
}

export interface FlushResult {
  sent: number;
  deferred: number;
  dead: number;
}

export class QueueFullError extends Error {
  readonly name = "QueueFullError";
}

export class RetryQueue {
  private handlers = new Map<string, QueueHandler<any>>();
  private listeners = new Set<Listener>();
  private items: QueueItem[] = [];
  private flushing: Promise<FlushResult> | null = null;
  private flushAgain = false;
  private snap: readonly QueueItem[] | null = null;
  private readonly o: Required<Omit<RetryQueueOptions, "storage">> & { storage: KeyValueStorage };

  constructor(opts: RetryQueueOptions = {}) {
    this.o = {
      storageKey: "wedding:queue:v1",
      storage: opts.storage ?? safeStorage(),
      maxItems: 300,
      maxAttempts: 15,
      baseDelayMs: 2_000,
      maxDelayMs: 60_000,
      pollMs: 15_000,
      now: Date.now,
      random: Math.random,
      isOnline: () => connection.isOnline(),
      reportToConnection: true,
      ...stripUndefined(opts),
    } as RetryQueue["o"];
    this.load();
  }

  register<P>(kind: string, handler: QueueHandler<P>): this {
    this.handlers.set(kind, handler as QueueHandler<any>);
    return this;
  }

  /** Re-enqueueing the same id is a no-op, so double taps can't double-send. */
  enqueue<P>(kind: string, payload: P, id: string = randomId()): QueueItem<P> {
    this.load();
    const existing = this.items.find((i) => i.id === id);
    if (existing) return existing as QueueItem<P>;
    if (this.items.length >= this.o.maxItems) throw new QueueFullError("Retry queue is full");
    const item: QueueItem<P> = { id, kind, payload, attempts: 0, nextAttemptAt: 0, createdAt: this.o.now() };
    this.items.push(item);
    this.save();
    if (this.flushing) this.flushAgain = true; // runFlush iterates a snapshot
    return item;
  }

  list(): readonly QueueItem[] {
    return this.items;
  }

  /** Immutable copy that only changes identity on change (for useSyncExternalStore). */
  snapshot = (): readonly QueueItem[] => {
    this.snap ??= this.items.map((i) => ({ ...i }));
    return this.snap;
  };
  get size(): number {
    return this.items.length;
  }
  get pendingCount(): number {
    return this.items.filter((i) => !i.dead).length;
  }

  remove(id: string): void {
    this.load();
    this.items = this.items.filter((i) => i.id !== id);
    this.save();
  }

  /** Revive a dead item (user tapped "retry"). */
  retry(id: string): void {
    this.load();
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    Object.assign(item, { dead: false, attempts: 0, nextAttemptAt: 0, lastError: undefined });
    this.save();
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Single-flight: concurrent calls share one pass. */
  flush(): Promise<FlushResult> {
    this.flushing ??= this.withCrossTabLock(() => this.runFlush()).finally(() => {
      this.flushing = null;
      if (this.flushAgain) {
        this.flushAgain = false;
        void this.flush();
      }
    });
    return this.flushing;
  }

  /** Flush on reconnect, on tab focus, and every pollMs. Returns a stop function. */
  start(): () => void {
    if (typeof window === "undefined") return () => {};
    const kick = () => void this.flush();
    const onVisible = () => document.visibilityState === "visible" && kick();
    const onStorage = (e: StorageEvent) => e.key === this.o.storageKey && this.load(true);
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("storage", onStorage);
    const timer = setInterval(kick, this.o.pollMs);
    kick();
    return () => {
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("storage", onStorage);
      clearInterval(timer);
    };
  }

  private async runFlush(): Promise<FlushResult> {
    this.load();
    const result: FlushResult = { sent: 0, deferred: 0, dead: 0 };
    if (!this.o.isOnline()) {
      result.deferred = this.pendingCount;
      return result;
    }
    // FIFO keeps chat order; snapshot because handlers may enqueue follow-ups.
    for (const item of [...this.items]) {
      if (item.dead) continue;
      if (item.nextAttemptAt > this.o.now()) {
        result.deferred++;
        continue;
      }
      const handler = this.handlers.get(item.kind);
      if (!handler) {
        result.deferred++; // registered later (e.g. by another page)
        continue;
      }
      try {
        await handler(item.payload, item);
        this.items = this.items.filter((i) => i.id !== item.id);
        result.sent++;
        this.save();
      } catch (err) {
        // enqueue()/remove() during the await reloads this.items: mutate the live copy.
        const live = this.items.find((i) => i.id === item.id);
        if (!live) continue;
        live.attempts++;
        live.lastError = describeError(err);
        if (isPermanent(err) || live.attempts >= this.o.maxAttempts) {
          live.dead = true;
          result.dead++;
        } else {
          live.nextAttemptAt =
            this.o.now() + backoffDelay(live.attempts - 1, this.o.baseDelayMs, this.o.maxDelayMs, this.o.random);
          result.deferred++;
        }
        this.save();
        // The network is down: don't burn attempts on every other item.
        if (err instanceof NetworkError || err instanceof TimeoutError) {
          result.deferred += this.items.filter((i) => !i.dead && i.id !== item.id && i.nextAttemptAt <= this.o.now()).length;
          break;
        }
      }
    }
    return result;
  }

  private async withCrossTabLock<T>(fn: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    if (!locks) return fn();
    // Another tab is flushing the same storage: skip, it will send our items too.
    const ran = await locks.request(this.o.storageKey, { ifAvailable: true }, async (lock) =>
      lock ? { value: await fn() } : null,
    );
    return ran ? ran.value : ({ sent: 0, deferred: this.pendingCount, dead: 0 } as T);
  }

  private load(notify = false): void {
    try {
      const raw = this.o.storage.getItem(this.o.storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      this.items = Array.isArray(parsed) ? parsed.filter(isQueueItem) : [];
    } catch {
      this.items = []; // corrupt JSON: start clean rather than crash the app
    }
    if (notify) this.emit();
  }

  private save(): void {
    try {
      this.o.storage.setItem(this.o.storageKey, JSON.stringify(this.items));
    } catch {
      // Quota exceeded: keep in memory; still flushes this session.
    }
    this.emit();
  }

  private emit(): void {
    this.snap = null;
    if (this.o.reportToConnection) connection.setQueued(this.pendingCount, this.o.storageKey);
    this.listeners.forEach((fn) => fn());
  }
}

function isQueueItem(v: unknown): v is QueueItem {
  const i = v as QueueItem;
  return !!i && typeof i.id === "string" && typeof i.kind === "string" && typeof i.attempts === "number";
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export function randomId(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === "function") return c.randomUUID();
  // RFC 4122 v4 from getRandomValues (randomUUID needs a secure context).
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
