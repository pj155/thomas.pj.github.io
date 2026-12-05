"use client";
import { useSyncExternalStore } from "react";
import { connection } from "@/lib/network";

/** Subtle top banner: offline, or sending queued items. Hidden when all is well. */
export function ConnectionPill() {
  const { status, queued } = useSyncExternalStore(connection.subscribe, connection.getSnapshot, connection.getServerSnapshot);
  if (status === "online") return null;
  const offline = status === "offline";
  const text = offline
    ? queued > 0
      ? `You're offline · ${queued} waiting to send`
      : "You're offline · showing saved content"
    : queued > 0
      ? `Sending ${queued} item${queued === 1 ? "" : "s"}…`
      : "Weak signal · retrying…";
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-40 flex justify-center pt-2" role="status" aria-live="polite">
      <span className={`rounded-full px-3 py-1 text-xs font-medium shadow-sm ${offline ? "bg-ink text-ivory" : "bg-kasavu text-ink"}`}>
        {!offline && <span className="mr-1.5 inline-block size-2 animate-pulse rounded-full bg-gold-deep align-middle" />}
        {text}
      </span>
    </div>
  );
}
