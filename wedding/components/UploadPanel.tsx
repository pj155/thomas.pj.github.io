"use client";
import { useEffect, useRef, useState } from "react";
import { eventEnd, eventStart, eventsChronological, type EventId } from "@/config/wedding.config";
import { getQueues, preparing, previewBlob, queuePhotos, removePhotoJob, uploadProgress, type PhotoJob } from "@/lib/client";
import { shortTitle } from "@/lib/format";
import { getGuest, setGuestName, type Guest } from "@/lib/guest";
import { useObjectUrl, useQueue } from "@/lib/hooks";
import type { QueueItem } from "@/lib/network";
import { useStore } from "@/lib/store";

const EVENTS = eventsChronological();
const MAX_BATCH = 30;

/** The event under way (or the latest one started) is the most likely tag for new photos. */
function suggestEvent(now = Date.now()): EventId | "" {
  const started = EVENTS.filter((e) => eventStart(e).getTime() - 2 * 3600_000 <= now);
  const current = started.find((e) => now <= eventEnd(e).getTime() + 3 * 3600_000);
  return (current ?? started.at(-1))?.id ?? "";
}

export function UploadPanel({ guest }: { guest: Guest }) {
  const queued = useQueue("photos") as readonly QueueItem<PhotoJob>[];
  const prep = useStore(preparing);
  const inputRef = useRef<HTMLInputElement>(null);
  const [eventId, setEventId] = useState<EventId | "">("");
  const [caption, setCaption] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const needsName = guest.source === "default";

  useEffect(() => setEventId(suggestEvent()), []);

  const pick = () => {
    if (needsName && !setGuestName(name)) return setErrors(["Please enter your name first"]);
    setErrors([]);
    inputRef.current?.click();
  };

  const onFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // allow picking the same file again
    if (!files.length) return;
    const errs: string[] = [];
    if (files.length > MAX_BATCH) errs.push(`Only the first ${MAX_BATCH} photos were added; please add the rest in another batch.`);
    const res = await queuePhotos(files.slice(0, MAX_BATCH), { guest: getGuest(), eventId: eventId || null, caption: caption.trim() || null });
    errs.push(...res.errors.map((x) => `${x.name}: ${x.message}`));
    setErrors(errs);
    if (res.queued) setCaption("");
  };

  return (
    <section className="mt-4 rounded-2xl border border-kasavu bg-white/80 p-3" aria-label="Upload photos">
      {needsName && (
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={60} autoComplete="name" className="mb-2 w-full rounded-lg border border-kasavu bg-ivory px-3 py-2 text-sm" />
      )}
      <div className="flex gap-2">
        <select value={eventId} onChange={(e) => setEventId(e.target.value as EventId | "")} aria-label="Event for these photos" className="min-w-0 flex-1 rounded-lg border border-kasavu bg-ivory px-2 py-2 text-sm">
          <option value="">No specific event</option>
          {EVENTS.map((e) => <option key={e.id} value={e.id}>{shortTitle(e)}</option>)}
        </select>
        <button onClick={pick} className="shrink-0 rounded-full bg-gold-deep px-4 py-2 text-sm font-medium text-ivory">Add photos</button>
      </div>
      <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption (optional)" maxLength={280} className="mt-2 w-full rounded-lg border border-kasavu bg-ivory px-3 py-2 text-sm" />
      <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={onFiles} />
      {errors.length > 0 && <ul className="mt-2 space-y-0.5 text-xs text-red-700">{errors.map((m, i) => <li key={i}>{m}</li>)}</ul>}

      {(prep.length > 0 || queued.length > 0) && (
        <ul className="mt-3 space-y-2">
          {prep.map((p) => (
            <li key={p.id} className="flex items-center gap-3 text-xs text-muted">
              <div className="size-12 shrink-0 animate-pulse rounded-md bg-kasavu/60" />
              <span className="truncate">Preparing {p.name}…</span>
            </li>
          ))}
          {queued.map((item) => <UploadRow key={item.id} item={item} />)}
        </ul>
      )}
    </section>
  );
}

function UploadRow({ item }: { item: QueueItem<PhotoJob> }) {
  const progress = useStore(uploadProgress)[item.id];
  const preview = useObjectUrl(() => previewBlob(item.id), [item.id]);
  const pct = progress ? Math.round((progress.loaded / Math.max(1, progress.total)) * 100) : 0;
  const { photos } = getQueues();
  const label = item.dead
    ? `Failed: ${item.lastError ?? "unknown error"}`
    : progress
      ? `Uploading ${pct}%`
      : item.attempts > 0
        ? /^(No connection|Connection timed out|Couldn't reach photo storage)$/.test(item.lastError ?? "")
          ? `Waiting for signal… (${item.lastError})`
          : `Will retry: ${item.lastError ?? "unknown error"}`
        : "Queued";
  return (
    <li className="flex items-center gap-3">
      {preview ? <img src={preview} alt="" className="size-12 shrink-0 rounded-md object-cover" /> : <div className="size-12 shrink-0 rounded-md bg-kasavu/60" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{item.payload.fileName}</p>
        <p className={`truncate text-[11px] ${item.dead ? "text-red-700" : "text-muted"}`}>{label}</p>
        {progress && (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-kasavu/60" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-gold-deep transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      {item.dead && (
        <div className="flex shrink-0 flex-col gap-1 text-[11px]">
          <button className="font-semibold text-gold-deep underline" onClick={() => { photos.retry(item.id); void photos.flush(); }}>Retry</button>
          <button className="text-muted underline" onClick={() => void removePhotoJob(item.id)}>Remove</button>
        </div>
      )}
    </li>
  );
}
