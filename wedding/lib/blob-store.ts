/**
 * Holds compressed photo blobs for queued uploads. The RetryQueue (localStorage)
 * stores only the key; the bytes live in IndexedDB so they survive a reload.
 * Falls back to memory (same-session retries only) when IndexedDB is unavailable.
 */
const DB = "wedding-blobs";
const STORE = "blobs";
const memory = new Map<string, Blob>();
let dbPromise: Promise<IDBDatabase | null> | undefined;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  dbPromise ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const req = op(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export async function putBlob(key: string, blob: Blob): Promise<void> {
  memory.set(key, blob);
  await run("readwrite", (s) => s.put(blob, key));
}

export async function getBlob(key: string): Promise<Blob | undefined> {
  return memory.get(key) ?? ((await run("readonly", (s) => s.get(key))) as Blob | undefined);
}

export async function deleteBlob(key: string): Promise<void> {
  memory.delete(key);
  await run("readwrite", (s) => s.delete(key));
}
