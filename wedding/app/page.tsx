import { eventsChronological, mapsDirectionsUrl, weddingConfig } from "@/config/wedding.config";

// Placeholder invite (full tabbed UI arrives in Prompt 2). Static: no per-request work.
export default function Home() {
  const { bride, groom } = weddingConfig.couple;
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <h1 className="text-center font-display text-4xl text-gold-deep">
        {bride} &amp; {groom}
      </h1>
      <ul className="mt-8 space-y-4">
        {eventsChronological().map((e) => (
          <li key={e.id} className="rounded-xl border border-kasavu bg-white/70 p-4">
            <p className="font-semibold">{e.title}</p>
            {e.malayalamSublabel && <p className="text-sm text-muted">{e.malayalamSublabel}</p>}
            <p className="mt-1 text-sm">
              {e.date} · {e.time} · {e.venueName}
            </p>
            <a className="mt-2 inline-block text-sm text-gold-deep underline" href={mapsDirectionsUrl(e)}>
              Directions
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
