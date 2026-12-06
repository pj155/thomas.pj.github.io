"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getJson } from "@/lib/client";
import type { Page, Photo } from "@/lib/types";

export function LatestPhotos() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  useEffect(() => {
    const ctrl = new AbortController();
    getJson<Page<Photo>>("/api/photos?limit=8", ctrl.signal).then((p) => setPhotos(p.items), () => {});
    return () => ctrl.abort();
  }, []);
  if (photos.length === 0) return null;
  return (
    <section className="mt-12 animate-fade-in">
      <div className="flex items-center justify-between px-5">
        <h2 className="font-display text-3xl text-ink">Latest photos</h2>
        <Link href="/photos" className="flex min-h-11 items-center px-2 text-[15px] font-semibold text-gold-deep">See all →</Link>
      </div>
      <ul className="mt-3 flex snap-x gap-2 overflow-x-auto px-5 pb-2">
        {photos.map((p) => (
          <li key={p.id} className="shrink-0 snap-start">
            <Link href="/photos" className="block transition-transform duration-150 active:scale-95">
              <img src={p.thumb_url} alt={p.caption ?? `Photo by ${p.guest_name}`} width={128} height={128} loading="lazy" decoding="async" className="size-32 rounded-2xl bg-kasavu/40 object-cover" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
