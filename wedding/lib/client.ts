/**
 * Browser-side wiring: two persistent queues (chat must never wait behind a
 * photo upload), their handlers, and observable progress/result stores.
 */
import { deleteBlob, getBlob, putBlob } from "./blob-store";
import { PermanentError, RetryQueue, fetchJson, randomId, type QueueItem, type ResilientFetchOptions } from "./network";
import { createStore } from "./store";
import type { Message, Photo, UploadUrlResponse } from "./types";
import { putWithProgress } from "./upload";
import { inferImageType } from "./upload-limits";
import type { EventId } from "@/config/wedding.config";
import type { Guest } from "./guest";

/** Reads: short timeout, a couple of retries; the poller retries later anyway. */
export const READ_OPTS: ResilientFetchOptions = { timeoutMs: 8_000, retries: 2 };
const WRITE_OPTS: ResilientFetchOptions = { timeoutMs: 12_000, retries: 2 };

export function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return fetchJson<T>(url, { headers: { Accept: "application/json" } }, { ...READ_OPTS, signal });
}

function postJson<T>(url: string, body: unknown, idempotencyKey: string): Promise<T> {
  return fetchJson<T>(
    url,
    { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify(body) },
    WRITE_OPTS,
  );
}

// ---------------------------------------------------------------- stores

/** Confirmed by the server this session; shown until the (edge-cached) feed catches up. */
export const sentMessages = createStore<Message[]>([]);
export const uploadedPhotos = createStore<Photo[]>([]);

export interface UploadProgress {
  loaded: number;
  total: number;
}
export const uploadProgress = createStore<Record<string, UploadProgress>>({});
/** Files being compressed before they enter the queue. */
export const preparing = createStore<{ id: string; name: string }[]>([]);

function setProgress(id: string, p: UploadProgress | null): void {
  uploadProgress.set((prev) => {
    const next = { ...prev };
    if (p) next[id] = p;
    else delete next[id];
    return next;
  });
}

// ---------------------------------------------------------------- jobs

export interface MessageJob {
  guest_name: string;
  guest_token: string;
  content: string;
}

export interface PhotoJob {
  guest_name: string;
  guest_token: string;
  event_id: EventId | null;
  caption: string | null;
  fileName: string;
  originalType: string;
  /** Null when compression fell back: the original doubles as thumbnail. */
  thumbType: string | null;
}

const blobKey = (id: string, kind: "original" | "thumb") => `${id}:${kind}`;

async function sendMessage(job: MessageJob, item: QueueItem<MessageJob>): Promise<void> {
  const { message } = await postJson<{ message: Message }>("/api/messages", { ...job, client_id: item.id }, item.id);
  sentMessages.set((list) => [message, ...list.filter((m) => m.id !== message.id)].slice(0, 50));
}

async function uploadPhoto(job: PhotoJob, item: QueueItem<PhotoJob>): Promise<void> {
  const original = await getBlob(blobKey(item.id, "original"));
  const thumb = job.thumbType ? await getBlob(blobKey(item.id, "thumb")) : null;
  if (!original || (job.thumbType && !thumb)) {
    throw new PermanentError("This photo is no longer stored on the phone; please choose it again");
  }
  const total = original.size + (thumb?.size ?? 0);
  setProgress(item.id, { loaded: 0, total });

  const files = [{ kind: "original", type: job.originalType, size: original.size }];
  if (thumb && job.thumbType) files.push({ kind: "thumb", type: job.thumbType, size: thumb.size });
  // Fresh short-lived URLs on every attempt; object keys are stable, so re-PUTs overwrite.
  const targets = await postJson<UploadUrlResponse>(
    "/api/upload-url",
    { client_id: item.id, guest_token: job.guest_token, files },
    `${item.id}:url:${item.attempts}`,
  );
  if (!targets.original) throw new PermanentError("Server did not return an upload URL");

  let base = 0;
  // Thumbnail first: small, and it's what the gallery shows.
  if (thumb && targets.thumb) {
    await putWithProgress(targets.thumb.uploadUrl, thumb, targets.thumb.headers, {
      onProgress: (loaded) => setProgress(item.id, { loaded, total }),
    });
    base = thumb.size;
  }
  await putWithProgress(targets.original.uploadUrl, original, targets.original.headers, {
    onProgress: (loaded) => setProgress(item.id, { loaded: base + loaded, total }),
  });

  const { photo } = await postJson<{ photo: Photo }>(
    "/api/photos",
    {
      client_id: item.id,
      guest_name: job.guest_name,
      guest_token: job.guest_token,
      event_id: job.event_id,
      caption: job.caption,
      thumb_url: targets.thumb?.publicUrl ?? targets.original.publicUrl,
      original_url: targets.original.publicUrl,
    },
    item.id,
  );
  uploadedPhotos.set((list) => [photo, ...list.filter((p) => p.id !== photo.id)]);
  setProgress(item.id, null);
  await Promise.all([deleteBlob(blobKey(item.id, "original")), deleteBlob(blobKey(item.id, "thumb"))]);
}

// ---------------------------------------------------------------- queues

let queues: { messages: RetryQueue; photos: RetryQueue } | null = null;

export function getQueues(): { messages: RetryQueue; photos: RetryQueue } {
  if (!queues) {
    const messages = new RetryQueue({ storageKey: "wedding:queue:messages:v1" });
    messages.register<MessageJob>("message", sendMessage);
    const photos = new RetryQueue({ storageKey: "wedding:queue:photos:v1", maxItems: 200, baseDelayMs: 4_000 });
    photos.register<PhotoJob>("photo", async (job, item) => {
      try {
        await uploadPhoto(job, item);
      } catch (err) {
        setProgress(item.id, null);
        throw err;
      }
    });
    queues = { messages, photos };
  }
  return queues;
}

export function startQueues(): () => void {
  const { messages, photos } = getQueues();
  const stops = [messages.start(), photos.start()];
  return () => stops.forEach((s) => s());
}

/** Optimistic send: queued (and persisted) immediately, sent as soon as possible. */
export function postMessage(guest: Guest, content: string): string {
  const { messages } = getQueues();
  const item = messages.enqueue<MessageJob>("message", { guest_name: guest.name, guest_token: guest.token, content }, randomId());
  void messages.flush();
  return item.id;
}

export interface QueuePhotosResult {
  queued: number;
  errors: { name: string; message: string }[];
}

/** Compresses one file at a time (low-end phones run out of memory decoding many 12 MP images at once). */
export async function queuePhotos(
  files: File[],
  opts: { guest: Guest; eventId: EventId | null; caption: string | null },
): Promise<QueuePhotosResult> {
  const { photos } = getQueues();
  const result: QueuePhotosResult = { queued: 0, errors: [] };
  const pending = files.map((f) => ({ id: randomId(), file: f }));
  preparing.set((p) => [...p, ...pending.map(({ id, file }) => ({ id, name: file.name }))]);
  // Loaded on first use so Invite/Chat don't ship the compressor.
  const { compressImage } = await import("./image-compression");
  for (const { id, file } of pending) {
    try {
      const c = await compressImage(file);
      await putBlob(blobKey(id, "original"), c.original);
      if (!c.fellBack) await putBlob(blobKey(id, "thumb"), c.thumb);
      photos.enqueue<PhotoJob>(
        "photo",
        {
          guest_name: opts.guest.name,
          guest_token: opts.guest.token,
          event_id: opts.eventId,
          caption: opts.caption,
          fileName: file.name,
          originalType: c.fellBack ? inferImageType(file) : c.original.type,
          thumbType: c.fellBack ? null : c.thumb.type,
        },
        id,
      );
      result.queued++;
      void photos.flush();
    } catch (err) {
      result.errors.push({ name: file.name, message: err instanceof Error ? err.message : String(err) });
    } finally {
      preparing.set((p) => p.filter((x) => x.id !== id));
    }
  }
  return result;
}

export async function removePhotoJob(id: string): Promise<void> {
  getQueues().photos.remove(id);
  setProgress(id, null);
  await Promise.all([deleteBlob(blobKey(id, "original")), deleteBlob(blobKey(id, "thumb"))]);
}

export async function previewBlob(id: string): Promise<Blob | undefined> {
  return (await getBlob(blobKey(id, "thumb"))) ?? (await getBlob(blobKey(id, "original")));
}
