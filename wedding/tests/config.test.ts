import { describe, expect, it } from "vitest";
import {
  coupleNames, coupleTitle, EVENT_IDS, eventEnd, eventStart, eventsChronological, guestNameFromQuery, isEventId,
  mapsDirectionsUrl, sanitizeGuestName, shareLink, weddingConfig,
} from "@/config/wedding.config";

describe("wedding config", () => {
  it("shows the couple in the configured order", () => {
    expect(coupleNames()).toEqual(["Mathews", "Sona"]);
    expect(coupleTitle()).toBe("Mathews & Sona");
    const saved = weddingConfig.couple.order;
    (weddingConfig.couple as { order: string }).order = "bride-first";
    try {
      expect(coupleTitle()).toBe("Sona & Mathews");
    } finally {
      (weddingConfig.couple as { order: string }).order = saved;
    }
  });
  it("has the four Syrian Christian events with unique ids and valid fields", () => {
    expect(EVENT_IDS).toEqual(["madhuram-veppu", "mothiram-maattal", "holy-matrimony", "reception-feast"]);
    for (const e of weddingConfig.events) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(Number.isNaN(eventStart(e).getTime())).toBe(false);
      expect(Math.abs(e.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(e.lng)).toBeLessThanOrEqual(180);
    }
    expect(isEventId("holy-matrimony")).toBe(true);
    expect(isEventId("<script>")).toBe(false);
  });
  it("computes IST instants and chronological order", () => {
    expect(eventStart({ date: "2027-01-14", time: "10:30" }).toISOString()).toBe("2027-01-14T05:00:00.000Z");
    const holy = weddingConfig.events.find((e) => e.id === "holy-matrimony")!;
    expect(eventEnd(holy).getTime() - eventStart(holy).getTime()).toBe(120 * 60_000);
    const order = eventsChronological().map((e) => eventStart(e).getTime());
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it("builds Google Maps directions links", () => {
    expect(mapsDirectionsUrl({ lat: 9.5916, lng: 76.5222 })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=9.5916,76.5222",
    );
  });
});

describe("?to= guest name", () => {
  it.each([
    ["Thomas%20Family", "Thomas Family"],
    ["Mr.%20%26%20Mrs.%20Mathew", "Mr. & Mrs. Mathew"],
    ["%E0%B4%9C%E0%B5%8B%E0%B4%B8%E0%B4%AB%E0%B5%8D", "ജോസഫ്"], // Malayalam incl. virama
    ["%3Cscript%3Ealert(1)%3C%2Fscript%3E", "script alert 1 script"],
    ["%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E", "img src x onerror alert 1"],
    ["javascript:alert(1)", "javascript alert 1"],
  ])("sanitizes %s", (raw, expected) => {
    const name = guestNameFromQuery(`?to=${raw}`);
    expect(name).toBe(expected);
    expect(name).not.toMatch(/[<>"`=():;/\\]/);
  });
  it("falls back for empty, symbol-only or missing names, and truncates long ones", () => {
    expect(guestNameFromQuery("")).toBe(weddingConfig.defaultGuestName);
    expect(guestNameFromQuery("?to=%3C%3E%22")).toBe(weddingConfig.defaultGuestName);
    expect(sanitizeGuestName("   ")).toBeNull();
    expect(sanitizeGuestName("a".repeat(500))!.length).toBe(60);
    expect(sanitizeGuestName("a\u0000b‮c")).toBe("a b c");
  });
  it("creates share links that round-trip", () => {
    const link = shareLink("https://wedding.example", "Ammachi & Appachan");
    expect(guestNameFromQuery(new URL(link).search)).toBe("Ammachi & Appachan");
  });
});
