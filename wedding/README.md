# Nasrani wedding MVP

Invite, guest chat and photo wall for a Kerala Syrian Christian wedding, built for
5,000–10,000 guests on unreliable mobile data. Lives apart from the Convoy app at the
repository root; deploy this folder as its own Vercel project (Root Directory: `wedding`).

```bash
npm install
npm run dev        # http://localhost:3000/?to=Thomas%20Family
npm test           # Vitest (schema tests run on real Postgres via PGlite)
npm run typecheck
npm run build
```

| File | Purpose |
| --- | --- |
| `config/wedding.config.ts` | Couple, theme, the four events, `?to=` sanitizing, Maps links. Replace every `PLACEHOLDER`. |
| `db/schema.sql` | `messages`, `photos`; keyset-pagination indexes; `client_id` makes queued retries idempotent. |
| `lib/network.ts` | `resilientFetch` (timeout, backoff + jitter, Retry-After), `connection` store, `RetryQueue` (localStorage). |
| `lib/blob-store.ts` | IndexedDB home for queued photo bytes. |
| `lib/image-compression.ts` | ≤400 KB thumbnail + ≤3 MB original, EXIF/GPS stripped, raw fallback for HEIC on Chrome. |
| `lib/cache-headers.ts`, `next.config.ts` | Immutable `/media`, `/fonts`; `s-maxage=10, swr=30` feeds; `no-store` for other API routes. |

Files in `public/media` are cached for a year: give them versioned names (`couple.v2.webp`).
