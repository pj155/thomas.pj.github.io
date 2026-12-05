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
    <section className="mt-10">
      <div className="flex items-baseline justify-between px-5">
        <h2 className="font-display text-2xl text-ink">Latest photos</h2>
        <Link href="/photos" className="text-sm text-gold-deep underline">See all</Link>
      </div>
      <ul className="mt-3 flex snap-x gap-2 overflow-x-auto px-5 pb-2">
        {photos.map((p) => (
          <li key={p.id} className="shrink-0 snap-start">
            <Link href="/photos">
              <img src={p.thumb_url} alt={p.caption ?? `Photo by ${p.guest_name}`} width={112} height={112} loading="lazy" decoding="async" className="size-28 rounded-lg bg-kasavu/40 object-cover" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
