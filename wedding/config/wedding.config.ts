/**
 * Single source of truth for the wedding.
 * TODO before launch: replace every value marked PLACEHOLDER with the real details.
 */

export type EventId =
  | "madhuram-veppu"
  | "mothiram-maattal"
  | "holy-matrimony"
  | "reception-feast";

export interface WeddingEvent {
  id: EventId;
  title: string;
  /** Optional Malayalam label shown under the title. */
  malayalamSublabel?: string;
  /** Local date in Asia/Kolkata, ISO `YYYY-MM-DD`. */
  date: string;
  /** Local start time in Asia/Kolkata, 24h `HH:mm`. */
  time: string;
  /** Expected duration in minutes; used for the .ics end time. */
  durationMinutes: number;
  venueName: string;
  address: string;
  lat: number;
  lng: number;
  dressCode: string;
  notes: string;
}

export interface ThemeTokens {
  /** Hex colours, also emitted as CSS variables in app/globals.css. */
  ivory: string;
  gold: string;
  goldDeep: string;
  kasavu: string;
  ink: string;
  muted: string;
  fontDisplay: string;
  fontBody: string;
}

export interface WeddingConfig {
  couple: {
    bride: string;
    groom: string;
    hashtag: string;
    /** Whose name is shown first everywhere (invite, title, calendar, announcements). */
    order: "groom-first" | "bride-first";
  };
  /** IANA zone; all event dates/times are local to it. */
  timeZone: "Asia/Kolkata";
  /** Fixed UTC offset for that zone (India has no DST). */
  utcOffset: "+05:30";
  defaultGuestName: string;
  /** Upper bound for `?to=` personalization after sanitizing. */
  maxGuestNameLength: number;
  theme: ThemeTokens;
  events: readonly WeddingEvent[];
}

export const weddingConfig = {
  couple: { groom: "Mathews", bride: "Sona", hashtag: "#MathewsWedsSona", order: "groom-first" },
  timeZone: "Asia/Kolkata",
  utcOffset: "+05:30",
  /** Shown after "Dear …" until the guest gives a name. */
  defaultGuestName: "Guest",
  maxGuestNameLength: 60,
  theme: {
    ivory: "#FBF7EE",
    gold: "#C9A227",
    goldDeep: "#8A6A12",
    kasavu: "#E9D9A6",
    ink: "#2B2118",
    muted: "#6E6256",
    fontDisplay: "'Cormorant Garamond', Georgia, serif",
    fontBody: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  },
  events: [
    {
      id: "madhuram-veppu",
      title: "Madhuram Veppu",
      malayalamSublabel: "മധുരംവെപ്പ്",
      date: "2027-01-13", // PLACEHOLDER
      time: "18:00",
      durationMinutes: 180,
      venueName: "Bride's Family Home", // PLACEHOLDER
      address: "Kottayam, Kerala", // PLACEHOLDER
      lat: 9.5916, // PLACEHOLDER
      lng: 76.5222,
      dressCode: "Traditional: kasavu saree / mundu",
      notes: "Family sweet-sharing blessing evening.",
    },
    {
      id: "mothiram-maattal",
      title: "Mothiram Maattal (Betrothal)",
      malayalamSublabel: "മോതിരംമാറ്റൽ",
      date: "2026-12-27", // PLACEHOLDER
      time: "11:00",
      durationMinutes: 120,
      venueName: "St. Thomas Parish Church", // PLACEHOLDER
      address: "Kottayam, Kerala", // PLACEHOLDER
      lat: 9.5916, // PLACEHOLDER
      lng: 76.5222,
      dressCode: "Semi-formal / pastel",
      notes: "Ring exchange followed by lunch.",
    },
    {
      id: "holy-matrimony",
      title: "Holy Matrimony / Church Ceremony",
      malayalamSublabel: "മിന്നുകെട്ട് · മന്ത്രകോടി",
      date: "2027-01-14", // PLACEHOLDER
      time: "10:30",
      durationMinutes: 120,
      venueName: "St. Thomas Parish Church", // PLACEHOLDER
      address: "Kottayam, Kerala", // PLACEHOLDER
      lat: 9.5916, // PLACEHOLDER
      lng: 76.5222,
      dressCode: "Formal; shoulders covered inside the church",
      notes: "Minnu and Manthrakodi. Please be seated 15 minutes early; no flash photography during the sacrament.",
    },
    {
      id: "reception-feast",
      title: "Reception & Feast",
      malayalamSublabel: "വിവാഹസത്കാരം · സദ്യ",
      date: "2027-01-14", // PLACEHOLDER
      time: "12:30",
      durationMinutes: 240,
      venueName: "Reception Auditorium", // PLACEHOLDER
      address: "Kottayam, Kerala", // PLACEHOLDER
      lat: 9.5916, // PLACEHOLDER
      lng: 76.5222,
      dressCode: "Festive formal",
      notes: "Lunch reception follows the church ceremony.",
    },
  ],
} as const satisfies WeddingConfig;

/** The couple's names in display order, e.g. ["Mathews", "Sona"]. */
export function coupleNames(): [string, string] {
  const { bride, groom, order } = weddingConfig.couple;
  return order === "groom-first" ? [groom, bride] : [bride, groom];
}

/** "Mathews & Sona" */
export function coupleTitle(): string {
  return coupleNames().join(" & ");
}

export const EVENT_IDS = weddingConfig.events.map((e) => e.id) as readonly EventId[];

export function isEventId(value: unknown): value is EventId {
  return typeof value === "string" && (EVENT_IDS as readonly string[]).includes(value);
}

export function getEvent(id: EventId): WeddingEvent | undefined {
  return weddingConfig.events.find((e) => e.id === id);
}

/** Events sorted by start time (config order is display-friendly, not chronological). */
export function eventsChronological(): WeddingEvent[] {
  return [...weddingConfig.events].sort((a, b) => eventStart(a).getTime() - eventStart(b).getTime());
}

/** Absolute start instant of an event (IST has no DST, so a fixed offset is exact). */
export function eventStart(e: Pick<WeddingEvent, "date" | "time">): Date {
  return new Date(`${e.date}T${e.time}:00${weddingConfig.utcOffset}`);
}

export function eventEnd(e: WeddingEvent): Date {
  return new Date(eventStart(e).getTime() + e.durationMinutes * 60_000);
}

export function mapsDirectionsUrl(e: Pick<WeddingEvent, "lat" | "lng">): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}`;
}

/**
 * Sanitizes the `?to=` guest name. Keeps letters (any script, incl. Malayalam
 * combining marks), digits, spaces and . ' & - ; drops everything else, so markup
 * or script payloads can never be rendered, even outside React's escaping.
 */
export function sanitizeGuestName(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N} .'&-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cut = Array.from(cleaned).slice(0, weddingConfig.maxGuestNameLength).join("").trim();
  return /[\p{L}\p{N}]/u.test(cut) ? cut : null;
}

/** Guest name from a URL search string or URLSearchParams, falling back to the default. */
export function guestNameFromQuery(search: string | URLSearchParams): string {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  return sanitizeGuestName(params.get("to")) ?? weddingConfig.defaultGuestName;
}

export function shareLink(origin: string, guestName: string): string {
  const url = new URL("/", origin);
  const name = sanitizeGuestName(guestName);
  if (name) url.searchParams.set("to", name);
  return url.toString();
}
