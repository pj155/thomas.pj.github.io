import Link from "next/link";
import { coupleNames, eventStart, eventsChronological, mapsDirectionsUrl, weddingConfig } from "@/config/wedding.config";
import { AddToCalendar } from "@/components/AddToCalendar";
import { Countdown } from "@/components/Countdown";
import { ChangeNameLink, GuestGreeting } from "@/components/GuestGreeting";
import { LatestPhotos } from "@/components/LatestPhotos";
import { ShareInvite } from "@/components/ShareInvite";
import { UpNextBadge } from "@/components/UpNextBadge";
import { IconChat, IconChevron, IconClock, IconMap, IconPhotos, StThomasCross } from "@/components/icons";
import { actionDisc, actionTile, primaryButton } from "@/components/ui";
import { formatTime, longDate } from "@/lib/format";
import { googleCalendarUrl } from "@/lib/ics";

/** Static: rendered once at build, served from the CDN. The hero rises in, in reading order. */
export default function InvitePage() {
  const [first, second] = coupleNames();
  const { hashtag } = weddingConfig.couple;
  return (
    <main className="pt-10">
      <header className="px-5 text-center">
        <div className="animate-pop">
          <StThomasCross className="w-20" />
        </div>
        <p className={`mt-4 text-xs uppercase tracking-[0.25em] text-muted animate-fade-up [animation-delay:150ms]`}>Together with their families</p>
        <h1 className={`mt-3 font-display text-5xl leading-tight text-ink animate-fade-up [animation-delay:250ms]`}>
          {first}
          <span className="block text-3xl text-gold">&amp;</span>
          {second}
        </h1>
        <div className={`mx-auto mt-6 max-w-xs animate-fade-up [animation-delay:400ms]`}>
          <GuestGreeting />
          <p className="mt-1 text-[15px] text-muted">with joy we invite you to share in our wedding celebrations.</p>
          <ChangeNameLink />
        </div>

        <nav aria-label="Quick actions" className={`mx-auto mt-6 grid max-w-xs grid-cols-3 animate-fade-up [animation-delay:550ms]`}>
          <ShareInvite />
          <Link href="/chat" className={actionTile}>
            <span className={actionDisc}><IconChat /></span>
            Send wishes
          </Link>
          <Link href="/photos" className={actionTile}>
            <span className={actionDisc}><IconPhotos /></span>
            Add photos
          </Link>
        </nav>
      </header>

      <div className={`mt-10 px-5 animate-fade-up [animation-delay:700ms]`}>
        <Countdown />
      </div>

      <section className="mt-12 px-5" aria-label="Schedule">
        <h2 className="font-display text-3xl">Celebrations</h2>
        <p className="mt-1 text-sm text-muted">Tap “Venue &amp; directions” for the place, map and calendar.</p>
        <ol className="mt-5 space-y-4">
          {eventsChronological().map((e) => (
            <li key={e.id} className="reveal-on-scroll overflow-hidden rounded-3xl border border-kasavu bg-white/85 shadow-sm">
              <div className="px-5 pt-5 pb-4">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold leading-snug text-ink">{e.title}</h3>
                  <UpNextBadge id={e.id} />
                </div>
                {e.malayalamSublabel && <p className="text-gold-deep" lang="ml">{e.malayalamSublabel}</p>}
                <p className="mt-2 flex items-center gap-2 text-[15px] text-ink">
                  <IconClock className="shrink-0 text-gold-deep" />
                  <time dateTime={eventStart(e).toISOString()}>
                    {longDate.format(eventStart(e))} · {formatTime(eventStart(e))}
                  </time>
                </p>
              </div>
              <details className="dropdown group border-t border-kasavu/70">
                <summary className="flex min-h-12 cursor-pointer items-center gap-2.5 px-5 py-3 text-[15px] font-semibold text-gold-deep transition-colors hover:bg-kasavu/20">
                  <IconMap />
                  <span className="flex-1">Venue &amp; directions</span>
                  <IconChevron className="transition-transform duration-300 group-open:rotate-180" />
                </summary>
                <div className="dropdown-body px-5 pb-5">
                  <p className="text-[15px] font-semibold">{e.venueName}</p>
                  <p className="text-[15px] text-muted">{e.address}</p>
                  {e.notes && <p className="mt-2 text-sm text-muted">{e.notes}</p>}
                  <div className="mt-4 grid gap-2">
                    <a href={mapsDirectionsUrl(e)} target="_blank" rel="noopener noreferrer" className={`w-full ${primaryButton}`}>
                      <IconMap /> Directions
                    </a>
                    <AddToCalendar google={googleCalendarUrl(e)} ics={`/ics/${e.id}`} />
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ol>
      </section>

      <LatestPhotos />

      <p className="mt-10 pb-6 text-center font-display text-lg text-gold-deep">{hashtag}</p>
    </main>
  );
}
