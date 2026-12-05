/** RFC 5545 calendar file for one event (served statically from /ics/[id]). */
import { eventEnd, eventStart, mapsDirectionsUrl, weddingConfig, type WeddingEvent } from "@/config/wedding.config";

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

export function buildIcs(e: WeddingEvent, now = new Date()): string {
  const { bride, groom } = weddingConfig.couple;
  const description = [e.malayalamSublabel, `Dress code: ${e.dressCode}`, e.notes, `Directions: ${mapsDirectionsUrl(e)}`]
    .filter(Boolean)
    .join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nasrani Wedding//Invite//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}-${e.date}@${bride.toLowerCase()}-${groom.toLowerCase()}.wedding`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(eventStart(e))}`,
    `DTEND:${stamp(eventEnd(e))}`,
    `SUMMARY:${esc(`${e.title} · ${bride} & ${groom}`)}`,
    `LOCATION:${esc(`${e.venueName}, ${e.address}`)}`,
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
