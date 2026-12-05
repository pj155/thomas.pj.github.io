import { weddingConfig, type WeddingEvent } from "@/config/wedding.config";

const tz = weddingConfig.timeZone;
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("en-IN", { timeZone: tz, day: "numeric", month: "short" });
export const longDate = new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** "10:32 am" today (IST), otherwise "14 Jan, 10:32 am". */
export function formatStamp(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const t = timeFmt.format(d);
  return dayKey.format(d) === dayKey.format(now) ? t : `${shortDay.format(d)}, ${t}`;
}

export function formatTime(d: Date): string {
  return timeFmt.format(d);
}

/** "Holy Matrimony / Church Ceremony" → "Holy Matrimony" for compact chips. */
export function shortTitle(e: Pick<WeddingEvent, "title">): string {
  return e.title.split(/\s[(/]/)[0]!.trim();
}
