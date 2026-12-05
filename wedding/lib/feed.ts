/** Client-side feed merging for polled, cursor-paginated lists (newest first). */
export interface FeedItem {
  id: string;
  created_at: string;
}

/** Descending by (created_at, id), matching the SQL ORDER BY. created_at strings are fixed-width ISO. */
export function compareDesc(a: FeedItem, b: FeedItem): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * Merges a freshly fetched first page into what is on screen.
 * Everything at or newer than the page's oldest item is replaced (so admin-hidden
 * items disappear); older already-loaded items are kept. If the fresh page doesn't
 * reach the newest item we already had, there may be a gap: reset to the fresh page.
 */
export function mergeFirstPage<T extends FeedItem>(
  prev: T[],
  fresh: T[],
  freshIsComplete: boolean,
): { items: T[]; reset: boolean } {
  if (prev.length === 0 || fresh.length === 0) return { items: fresh, reset: true };
  const boundary = fresh[fresh.length - 1]!;
  const newestPrev = prev[0]!;
  if (!freshIsComplete && compareDesc(boundary, newestPrev) < 0) return { items: fresh, reset: true };
  const older = freshIsComplete ? [] : prev.filter((p) => compareDesc(p, boundary) > 0);
  return { items: [...fresh, ...older], reset: false };
}

/** Appends an older page, dropping anything already present. */
export function appendPage<T extends FeedItem>(prev: T[], older: T[]): T[] {
  const seen = new Set(prev.map((p) => p.id));
  return [...prev, ...older.filter((o) => !seen.has(o.id))];
}

/** Union by id, sorted newest first. */
export function unionById<T extends FeedItem>(...lists: T[][]): T[] {
  const map = new Map<string, T>();
  for (const list of lists) for (const item of list) if (!map.has(item.id)) map.set(item.id, item);
  return [...map.values()].sort(compareDesc);
}
