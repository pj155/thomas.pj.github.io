import { EVENT_IDS, getEvent, isEventId } from "@/config/wedding.config";
import { buildIcs } from "@/lib/ics";

// Pre-rendered at build time: served as a static file from the CDN.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return EVENT_IDS.map((id) => ({ id }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = isEventId(id) ? getEvent(id) : undefined;
  if (!event) return new Response("Not found", { status: 404 });
  return new Response(buildIcs(event), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // inline: iOS Safari shows its "Add to Calendar" sheet rather than saving a download.
      "Content-Disposition": `inline; filename="${event.id}.ics"`,
      "Cache-Control": "public, max-age=300, s-maxage=3600",
    },
  });
}
