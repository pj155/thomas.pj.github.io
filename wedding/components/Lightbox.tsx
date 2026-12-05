"use client";
import { useEffect, useRef, useState } from "react";
import { getEvent } from "@/config/wedding.config";
import { formatStamp, shortTitle } from "@/lib/format";
import type { Photo } from "@/lib/types";
import { IconClose, IconDownload } from "./icons";

interface Props {
  photos: Photo[];
  index: number;
  onIndex(i: number): void;
  onClose(): void;
}

/** Full-screen viewer: shows the cached thumbnail at once, swaps in the original when it arrives. */
export function Lightbox({ photos, index, onIndex, onClose }: Props) {
  const photo = photos[index];
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const touchX = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const go = (d: number) => {
    const i = index + d;
    if (i >= 0 && i < photos.length) onIndex(i);
  };

  // Latest callbacks via refs so the mount-only effect never re-steals focus.
  const goRef = useRef(go);
  goRef.current = go;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "ArrowLeft") goRef.current(-1);
      if (e.key === "ArrowRight") goRef.current(1);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!photo) return null;
  const event = photo.event_id ? getEvent(photo.event_id) : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white"
      onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        const start = touchX.current;
        const end = e.changedTouches[0]?.clientX;
        if (start != null && end != null && Math.abs(end - start) > 50) go(end < start ? 1 : -1);
        touchX.current = null;
      }}
    >
      <div className="flex items-center justify-between p-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <button ref={closeRef} onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-white/10"><IconClose /></button>
        <span className="text-xs text-white/70">{index + 1} / {photos.length}</span>
        <a href={photo.original_url} download target="_blank" rel="noopener noreferrer" aria-label="Download original" className="rounded-full p-2 hover:bg-white/10">
          <IconDownload />
        </a>
      </div>
      <div className="relative flex-1">
        <img src={photo.thumb_url} alt="" aria-hidden="true" className="absolute inset-0 m-auto max-h-full max-w-full object-contain" />
        <img
          key={photo.id}
          src={photo.original_url}
          alt={photo.caption ?? `Photo by ${photo.guest_name}`}
          decoding="async"
          onLoad={() => setLoadedId(photo.id)}
          className={`absolute inset-0 m-auto max-h-full max-w-full object-contain transition-opacity duration-300 ${loadedId === photo.id ? "opacity-100" : "opacity-0"}`}
        />
        {index > 0 && <button onClick={() => go(-1)} aria-label="Previous photo" className="absolute inset-y-0 left-0 w-1/5" />}
        {index < photos.length - 1 && <button onClick={() => go(1)} aria-label="Next photo" className="absolute inset-y-0 right-0 w-1/5" />}
      </div>
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-sm">
        {photo.caption && <p className="mb-1">{photo.caption}</p>}
        <p className="text-xs text-white/70">
          {photo.guest_name}
          {event ? ` · ${shortTitle(event)}` : ""} · {formatStamp(photo.created_at)}
        </p>
      </div>
    </div>
  );
}
