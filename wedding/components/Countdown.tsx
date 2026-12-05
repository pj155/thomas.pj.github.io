"use client";
import { eventStart, eventsChronological } from "@/config/wedding.config";
import { useNow } from "@/lib/hooks";
import { shortTitle } from "@/lib/format";

const EVENTS = eventsChronological();

export function Countdown() {
  const now = useNow(1000);
  // Reserve height before mount so nothing jumps.
  if (now === null) return <div className="h-[92px]" aria-hidden="true" />;
  const next = EVENTS.find((e) => eventStart(e).getTime() > now);
  if (!next) {
    return <p className="flex h-[92px] items-center justify-center text-center font-display text-xl text-gold-deep">Thank you for celebrating with us</p>;
  }
  let s = Math.floor((eventStart(next).getTime() - now) / 1000);
  const parts: [number, string][] = [];
  for (const [unit, label] of [[86400, "days"], [3600, "hrs"], [60, "min"], [1, "sec"]] as const) {
    parts.push([Math.floor(s / unit), label]);
    s %= unit;
  }
  return (
    <div className="h-[92px] text-center" aria-live="off">
      <p className="text-xs uppercase tracking-[0.2em] text-muted">Until {shortTitle(next)}</p>
      <div className="mt-2 flex justify-center gap-3">
        {parts.map(([n, label]) => (
          <div key={label} className="w-16 rounded-lg border border-kasavu bg-white/70 py-1.5">
            <div className="font-display text-2xl tabular-nums text-ink">{String(n).padStart(2, "0")}</div>
            <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
