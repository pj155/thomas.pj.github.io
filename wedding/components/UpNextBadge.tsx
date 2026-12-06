"use client";
import { eventStart, eventsChronological, type EventId } from "@/config/wedding.config";
import { useNow } from "@/lib/hooks";

const EVENTS = eventsChronological();

/** "Up next" on the next celebration that hasn't started yet. */
export function UpNextBadge({ id }: { id: EventId }) {
  const now = useNow(60_000);
  if (now === null) return null;
  const next = EVENTS.find((e) => eventStart(e).getTime() > now);
  if (next?.id !== id) return null;
  return (
    <span className="shrink-0 animate-pop rounded-full bg-gold-deep px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-ivory">
      Up next
    </span>
  );
}
