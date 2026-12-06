"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { eventsChronological, type EventId } from "@/config/wedding.config";
import { getJson, uploadedPhotos } from "@/lib/client";
import { appendPage, mergeFirstPage, unionById } from "@/lib/feed";
import { shortTitle } from "@/lib/format";
import { useGuest } from "@/lib/guest";
import { usePolling } from "@/lib/hooks";
import { describeError } from "@/lib/network";
import { useStore } from "@/lib/store";
import type { Page, Photo } from "@/lib/types";
import { IconRefresh } from "./icons";
import { iconButton } from "./ui";
import { Lightbox } from "./Lightbox";
import { UploadPanel } from "./UploadPanel";

const EVENTS = eventsChronological();
const LIMIT = 30;

export function PhotosView() {
  const guest = useGuest();
  const uploaded = useStore(uploadedPhotos);
  const [filter, setFilter] = useState<EventId | "all">("all");
  const [mine, setMine] = useState(false);
  const [items, setItems] = useState<Photo[]>([]);
  const itemsRef = useRef<Photo[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const generation = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);

  const baseUrl = useMemo(() => {
    const q = new URLSearchParams({ limit: String(LIMIT) });
    if (filter !== "all") q.set("event", filter);
    if (mine && guest.token) q.set("mine", guest.token);
    return `/api/photos?${q}`;
  }, [filter, mine, guest.token]);

  const apply = (next: Photo[]) => {
    itemsRef.current = next;
    setItems(next);
  };

  const refresh = useCallback(async () => {
    const gen = generation.current;
    const page = await getJson<Page<Photo>>(baseUrl);
    if (gen !== generation.current) return; // filter changed while loading
    const { items: next, reset } = mergeFirstPage(itemsRef.current, page.items, page.nextCursor === null);
    apply(next);
    if (reset) setCursor(page.nextCursor);
    setState("ready");
  }, [baseUrl]);

  useEffect(() => {
    generation.current++;
    apply([]);
    setCursor(null);
    setState("loading");
    refresh().catch(() => setState("error"));
  }, [refresh]);
  usePolling(refresh, 30_000, state === "ready");

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const gen = generation.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await getJson<Page<Photo>>(`${baseUrl}&cursor=${encodeURIComponent(cursor)}`);
      if (gen !== generation.current) return;
      apply(appendPage(itemsRef.current, page.items));
      setCursor(page.nextCursor);
    } catch (err) {
      setMoreError(describeError(err));
    } finally {
      setLoadingMore(false);
    }
  }, [baseUrl, cursor, loadingMore]);

  // Infinite scroll, 600px ahead of the bottom; the button below is the fallback.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor || moreError) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && void loadMore(), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, loadMore, moreError]);

  const manualRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } catch {
      /* the pill shows connectivity */
    } finally {
      setRefreshing(false);
    }
  };

  // This session's own uploads appear at once, before the edge-cached feed catches up.
  const photos = unionById(uploaded.filter((p) => filter === "all" || p.event_id === filter), items);

  const chip = (active: boolean) =>
    `shrink-0 min-h-11 rounded-full border px-4 text-sm transition-colors duration-200 active:scale-95 ${active ? "border-gold-deep bg-gold-deep text-ivory" : "border-kasavu bg-white/70 text-ink"}`;

  return (
    <main className="px-4 pt-6">
      <div className="flex items-center justify-between">
        <h1 className="animate-fade-up font-display text-4xl">Photos</h1>
        <button onClick={manualRefresh} disabled={refreshing} className={iconButton} aria-label="Refresh photos">
          <IconRefresh spinning={refreshing} />
        </button>
      </div>

      <UploadPanel guest={guest} />

      <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filter photos">
        <button className={chip(filter === "all")} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
        {EVENTS.map((e) => (
          <button key={e.id} className={chip(filter === e.id)} aria-pressed={filter === e.id} onClick={() => setFilter(e.id)}>
            {shortTitle(e)}
          </button>
        ))}
        <button className={chip(mine)} aria-pressed={mine} onClick={() => setMine((m) => !m)}>My uploads</button>
      </div>

      {photos.length > 0 && (
        <ul className="mt-3 grid grid-cols-3 gap-1">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button onClick={() => setOpen(i)} className="block w-full" aria-label={`Open photo by ${p.guest_name}`}>
                <img
                  src={p.thumb_url}
                  alt={p.caption ?? `Photo by ${p.guest_name}`}
                  width={300}
                  height={300}
                  loading="lazy"
                  decoding="async"
                  className="aspect-square w-full animate-fade-in rounded-md bg-kasavu/40 object-cover transition-transform duration-200 active:scale-95"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      {state === "loading" && <p className="mt-6 text-center text-sm text-muted">Loading photos…</p>}
      {state === "error" && (
        <p className="mt-6 text-center text-sm text-muted">
          Couldn&apos;t load photos. <button className="underline" onClick={() => { setState("loading"); refresh().catch(() => setState("error")); }}>Try again</button>
        </p>
      )}
      {state === "ready" && photos.length === 0 && (
        <p className="mt-6 text-center text-sm text-muted">{mine ? "You haven't shared any photos yet." : "No photos yet. Share the first one!"}</p>
      )}

      <div ref={sentinel} />
      {cursor && (
        <div className="my-4 text-center">
          <button onClick={() => void loadMore()} disabled={loadingMore} className="min-h-12 rounded-full border border-kasavu px-5 text-[15px] text-gold-deep transition-transform active:scale-95">
            {loadingMore ? "Loading…" : "Load more"}
          </button>
          {moreError && <p className="mt-1 text-xs text-red-700">{moreError}</p>}
        </div>
      )}

      {open !== null && <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </main>
  );
}
