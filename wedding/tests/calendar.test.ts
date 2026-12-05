import { describe, expect, it } from "vitest";
import { getEvent, weddingConfig } from "@/config/wedding.config";
import { buildIcs, googleCalendarUrl } from "@/lib/ics";

const betrothal = getEvent("mothiram-maattal")!;

describe("Add to calendar", () => {
  it("Google Calendar link: pre-filled event in UTC (11:00 IST = 05:30Z)", () => {
    const url = new URL(googleCalendarUrl(betrothal));
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("dates")).toBe("20261227T053000Z/20261227T073000Z");
    expect(url.searchParams.get("text")).toBe("Mothiram Maattal (Betrothal) · Mathews & Sona");
    expect(url.searchParams.get("location")).toBe(`${betrothal.venueName}, ${betrothal.address}`);
    expect(url.searchParams.get("ctz")).toBe("Asia/Kolkata");
    const details = url.searchParams.get("details")!;
    expect(details).toContain(betrothal.malayalamSublabel);
    expect(details).toContain("https://www.google.com/maps/dir/");
  });

  it("every event gets a valid link with an end after its start", () => {
    for (const e of weddingConfig.events) {
      const [start, end] = new URL(googleCalendarUrl(e)).searchParams.get("dates")!.split("/");
      expect(start).toMatch(/^\d{8}T\d{6}Z$/);
      expect(end! > start!).toBe(true);
    }
  });

  it("no dress code anywhere in the calendar entry", () => {
    for (const e of weddingConfig.events) {
      expect(googleCalendarUrl(e).toLowerCase()).not.toContain("dress");
      expect(buildIcs(e).toLowerCase()).not.toContain("dress");
    }
  });

  it(".ics keeps the same times as the Google link", () => {
    const ics = buildIcs(betrothal);
    expect(ics).toContain("DTSTART:20261227T053000Z");
    expect(ics).toContain("DTEND:20261227T073000Z");
  });
});
