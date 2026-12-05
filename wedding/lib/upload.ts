/** PUT with upload progress (fetch can't report it) and an idle timeout suited to slow 3G. */
import { AbortedError, HttpError, NetworkError, TimeoutError, parseRetryAfter } from "./network";

export interface PutOptions {
  onProgress?: (loaded: number, total: number) => void;
  /** Abort if no bytes move for this long (a total timeout would kill slow-but-alive uploads). */
  idleTimeoutMs?: number;
  signal?: AbortSignal;
}

export function putWithProgress(url: string, body: Blob, headers: Record<string, string>, opts: PutOptions = {}): Promise<void> {
  const { onProgress, idleTimeoutMs = 30_000, signal } = opts;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortedError());
    const xhr = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        xhr.abort();
      }, idleTimeoutMs);
    };
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => xhr.abort();

    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      arm();
      onProgress?.(e.loaded, e.lengthComputable ? e.total : body.size);
    };
    xhr.onload = () => {
      done();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(body.size, body.size);
        resolve();
      } else {
        reject(new HttpError(xhr.status, String(xhr.responseText ?? "").slice(0, 500), parseRetryAfter(xhr.getResponseHeader("Retry-After"))));
      }
    };
    // Another host (photo storage): a failure here says nothing about reaching our API,
    // so it doesn't count toward "offline" (which would pause the chat queue too).
    xhr.onerror = () => {
      done();
      reject(new NetworkError(undefined, "Couldn't reach photo storage"));
    };
    xhr.onabort = () => {
      done();
      reject(timedOut ? new TimeoutError(idleTimeoutMs) : new AbortedError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    arm();
    xhr.send(body);
  });
}
