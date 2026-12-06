"use client";
import { eventStart, eventsChronological } from "@/config/wedding.config";
import { useNow } from "@/lib/hooks";
import { shortTitle } from "@/lib/format";

const EVENTS = eventsChronological();

export function Countdown() {
  const now = useNow(1000);
  // Reserve height before mount so nothing jumps.
  if (now === null) return <div className="h-[108px]" aria-hidden="true" />;
  const next = EVENTS.find((e) => eventStart(e).getTime() > now);
  if (!next) {
    return <p className="flex h-[108px] items-center justify-center text-center font-display text-2xl text-gold-deep">Thank you for celebrating with us</p>;
  }
  let s = Math.floor((eventStart(next).getTime() - now) / 1000);
  const parts: [number, string][] = [];
  for (const [unit, label] of [[86400, "days"], [3600, "hrs"], [60, "min"], [1, "sec"]] as const) {
    parts.push([Math.floor(s / unit), label]);
    s %= unit;
  }
  return (
    <div className="h-[108px] text-center" aria-live="off">
      <p className="text-xs uppercase tracking-[0.2em] text-muted">Until {shortTitle(next)}</p>
      <div className="mt-2.5 flex justify-center gap-2">
        {parts.map(([n, label]) => (
          <div key={label} className="w-[4.25rem] overflow-hidden rounded-2xl border border-kasavu bg-white/80 py-2 shadow-sm">
            {/* Keyed on the value, so each change plays a short tick. */}
            <div key={n} className="animate-tick font-display text-3xl leading-tight tabular-nums text-ink">
              {String(n).padStart(2, "0")}
            </div>
            <div className="text-[11px] uppercase tracking-wider text-muted">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
