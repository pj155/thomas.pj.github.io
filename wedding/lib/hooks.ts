"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getQueues } from "./client";
import type { QueueItem } from "./network";

/** Current time, ticking; null until mounted (avoids hydration mismatches). */
export function useNow(intervalMs: number): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * Polls only while the tab is visible, with ±20% jitter so thousands of phones
 * don't sync up, and backs off (x2 per failure, max 60s) while requests fail.
 * Polls immediately when the tab becomes visible again or the network returns.
 */
export function usePolling(fn: () => Promise<unknown>, baseMs: number, enabled = true): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;
    let running = false;
    const schedule = () => {
      clearTimeout(timer);
      const delay = Math.min(60_000, baseMs * 2 ** failures) * (0.8 + Math.random() * 0.4);
      timer = setTimeout(tick, delay);
    };
    const tick = async () => {
      if (stopped || running || document.visibilityState !== "visible") return; // resumes on visibilitychange
      running = true;
      try {
        await fnRef.current();
        failures = 0;
      } catch {
        failures = Math.min(failures + 1, 3);
      } finally {
        running = false;
      }
      if (!stopped) schedule();
    };
    const wake = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        void tick();
      } else clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [baseMs, enabled]);
}

const EMPTY: readonly QueueItem[] = [];

export function useQueue(name: "messages" | "photos"): readonly QueueItem[] {
  return useSyncExternalStore(
    (fn) => getQueues()[name].subscribe(fn),
    () => getQueues()[name].snapshot(),
    () => EMPTY,
  );
}

/** Object URL for a Blob, revoked on change/unmount. */
export function useObjectUrl(load: () => Promise<Blob | undefined>, deps: unknown[]): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let cancelled = false;
    void load().then((b) => {
      if (cancelled || !b) return;
      u = URL.createObjectURL(b);
      setUrl(u);
    });
    return () => {
      cancelled = true;
      if (u) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return url;
}
