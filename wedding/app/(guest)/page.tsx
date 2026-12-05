import { coupleNames, eventStart, eventsChronological, mapsDirectionsUrl, weddingConfig } from "@/config/wedding.config";
import { Countdown } from "@/components/Countdown";
import { GuestGreeting } from "@/components/GuestGreeting";
import { LatestPhotos } from "@/components/LatestPhotos";
import { IconCalendar, IconMap, StThomasCross } from "@/components/icons";
import { formatTime, longDate } from "@/lib/format";

/** Static: rendered once at build, served from the CDN. */
export default function InvitePage() {
  const [first, second] = coupleNames();
  const { hashtag } = weddingConfig.couple;
  return (
    <main className="pt-10">
      <header className="px-5 text-center">
        <StThomasCross className="w-20" />
        <p className="mt-4 text-xs uppercase tracking-[0.25em] text-muted">Together with their families</p>
        <h1 className="mt-3 font-display text-5xl leading-tight text-ink">
          {first}
          <span className="block text-3xl text-gold">&amp;</span>
          {second}
        </h1>
        <div className="mx-auto mt-6 max-w-xs">
          <GuestGreeting />
          <p className="mt-1 text-sm text-muted">with joy we invite you to share in our wedding celebrations.</p>
        </div>
      </header>

      <div className="mt-8 px-5">
        <Countdown />
      </div>

      <section className="mt-10 px-5" aria-label="Schedule">
        <h2 className="font-display text-2xl">Celebrations</h2>
        <ol className="mt-4 space-y-4">
          {eventsChronological().map((e) => (
            <li key={e.id} className="rounded-2xl border border-kasavu bg-white/80 p-4 shadow-sm">
              <h3 className="font-semibold text-ink">{e.title}</h3>
              {e.malayalamSublabel && <p className="text-sm text-gold-deep" lang="ml">{e.malayalamSublabel}</p>}
              <p className="mt-2 text-sm">
                <time dateTime={eventStart(e).toISOString()}>
                  {longDate.format(eventStart(e))} · {formatTime(eventStart(e))}
                </time>
              </p>
              <p className="text-sm font-medium">{e.venueName}</p>
              <p className="text-sm text-muted">{e.address}</p>
              <p className="mt-2 text-xs text-muted"><span className="font-semibold text-ink">Dress code:</span> {e.dressCode}</p>
              {e.notes && <p className="mt-1 text-xs text-muted">{e.notes}</p>}
              <div className="mt-3 flex gap-2">
                <a href={mapsDirectionsUrl(e)} target="_blank" rel="noopener noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-gold-deep px-3 py-2 text-sm font-medium text-ivory">
                  <IconMap /> Directions
                </a>
                <a href={`/ics/${e.id}`} download={`${e.id}.ics`} className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-gold-deep px-3 py-2 text-sm font-medium text-gold-deep">
                  <IconCalendar /> Add to calendar
                </a>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <LatestPhotos />

      <p className="mt-10 pb-6 text-center text-sm text-muted">{hashtag}</p>
    </main>
  );
}
