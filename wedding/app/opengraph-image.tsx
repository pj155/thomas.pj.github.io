import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { StThomasCross } from "@/components/icons";
import { coupleNames, eventStart, eventsChronological, weddingConfig } from "@/config/wedding.config";

/** Link-preview card (WhatsApp, Facebook, Messenger, X), rendered once at build time. */
export const alt = `${coupleNames().join(" & ")} are getting married`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const [first, second] = coupleNames();
  const { ivory, gold, goldDeep, kasavu, ink, muted } = weddingConfig.theme;
  const events = eventsChronological();
  const wedding = events.find((e) => e.id === "holy-matrimony") ?? events[events.length - 1]!;
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: weddingConfig.timeZone, day: "numeric", month: "long", year: "numeric" }).format(eventStart(wedding));
  const town = wedding.address.split(",")[0]!.trim();
  const serif = await readFile(join(process.cwd(), "app/fonts/CormorantGaramond-Medium-latin.woff"));

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", background: ivory, color: ink, fontFamily: "Cormorant" }}>
        <div style={{ position: "absolute", top: 24, left: 24, right: 24, bottom: 24, border: `3px solid ${kasavu}`, borderRadius: 24, display: "flex" }} />
        <div style={{ position: "absolute", top: 36, left: 36, right: 36, bottom: 36, border: `1px solid ${gold}`, borderRadius: 16, display: "flex" }} />
        <div style={{ width: 380, display: "flex", justifyContent: "center", color: goldDeep }}>
          <StThomasCross width={210} height={273} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <div style={{ fontSize: 30, letterSpacing: 6, color: muted, textTransform: "uppercase" }}>Together with their families</div>
          <div style={{ fontSize: 120, lineHeight: 1.05, marginTop: 16 }}>{first}</div>
          <div style={{ fontSize: 72, lineHeight: 1, color: gold }}>&amp;</div>
          <div style={{ fontSize: 120, lineHeight: 1.05 }}>{second}</div>
          <div style={{ fontSize: 40, marginTop: 24, color: goldDeep }}>{`${date} · ${town}`}</div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Cormorant", data: serif, weight: 500, style: "normal" }] },
  );
}
