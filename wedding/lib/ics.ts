/**
 * "Add to calendar": an RFC 5545 file (served statically from /ics/[id]; opens Apple Calendar on
 * iPhone and iPad) and a Google Calendar link (opens the Google Calendar app or site elsewhere).
 */
import { coupleNames, coupleTitle, eventEnd, eventStart, mapsDirectionsUrl, weddingConfig, type WeddingEvent } from "@/config/wedding.config";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Folds lines at 75 octets, as calendar apps (notably Outlook) require. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const summary = (e: WeddingEvent) => `${e.title} · ${coupleTitle()}`;
const place = (e: WeddingEvent) => `${e.venueName}, ${e.address}`;
const describe = (e: WeddingEvent) => [e.malayalamSublabel, e.notes, `Directions: ${mapsDirectionsUrl(e)}`].filter(Boolean).join("\n");

/** Google Calendar's "new event" page, pre-filled; times in UTC so the guest's own zone is right. */
export function googleCalendarUrl(e: WeddingEvent): string {
  const q = (s: string) => encodeURIComponent(s);
  return (
    "https://calendar.google.com/calendar/render?action=TEMPLATE" +
    `&text=${q(summary(e))}` +
    `&dates=${stamp(eventStart(e))}/${stamp(eventEnd(e))}` +
    `&details=${q(describe(e))}` +
    `&location=${q(place(e))}` +
    `&ctz=${q(weddingConfig.timeZone)}`
  );
}

export function buildIcs(e: WeddingEvent, now = new Date()): string {
  const description = describe(e);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nasrani Wedding//Invite//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}-${e.date}@${coupleNames().join("-").toLowerCase().replace(/[^a-z0-9-]/g, "")}.wedding`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(eventStart(e))}`,
    `DTEND:${stamp(eventEnd(e))}`,
    `SUMMARY:${esc(summary(e))}`,
    `LOCATION:${esc(place(e))}`,
    `GEO:${e.lat};${e.lng}`,
    `DESCRIPTION:${esc(description)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(e.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
