# Nasrani wedding app

Invite, guest chat and photo wall for a Kerala Syrian Christian wedding, built for
5,000–10,000 guests on unreliable mobile data. It lives apart from the Convoy app at
the repository root: deploy this folder as its own Vercel project (Root Directory: `wedding`).

```bash
npm install
npm run dev        # http://localhost:3000/?to=Thomas%20Family  (no accounts needed)
npm test           # Vitest; DB tests run on real Postgres via PGlite
npm run typecheck
npm run build
```

Without `DATABASE_URL` / `R2_*` the app runs fully locally (embedded PGlite + `.data/uploads`).
Set `ADMIN_PIN` in `.env.local` to use `/admin`.

## Routes

| Path | What |
| --- | --- |
| `/`, `/chat`, `/photos` | Guest tabs (static HTML; data fetched client-side). `?to=Name` personalises. |
| `/admin` | PIN gate: pin/hide messages, post announcements, hide/restore photos, share links (+WhatsApp), export manifest. |
| `/ics/[event]` | Static calendar file per event. |
| `GET /api/messages?limit&cursor` | Feed + pinned (first page). Edge-cached 10 s, SWR 30 s. |
| `POST /api/messages` | `{client_id, guest_token, guest_name, content}`; idempotent on `client_id`. |
| `GET /api/photos?limit&cursor&event&mine` | Gallery. `mine=<guest_token>` is `no-store`. |
| `POST /api/photos` | Metadata after upload; URLs must be ones `/api/upload-url` issued for this guest. |
| `POST /api/upload-url` | Presigned PUTs for `original` (+`thumb`); MIME and exact size are signed. |
| `/api/admin/*` | `session` (login/logout), `messages`, `photos`, `export?format=json|csv|urls`. |

## How it copes with weak signal

- Messages and photos go into persistent queues (localStorage; photo bytes in IndexedDB),
  so a drop or even closing the tab loses nothing. They flush on reconnect, tab focus and every 15 s,
  with exponential backoff + jitter. Chat and photos use separate queues so a slow upload never blocks a message.
- Photos are compressed in the browser (~2–3 MB original, ~300–400 KB thumbnail, EXIF/GPS stripped).
  Uploads go straight to R2 with an idle timeout, so slow-but-moving uploads aren't killed.
- Feeds poll only while the tab is visible (12 s chat / 30 s photos, ±20% jitter), and every guest hits
  the same URL, so the CDN answers almost all polls.

## Production setup

1. **Postgres:** create a database (Supabase or Neon), run `db/schema.sql`, and set `DATABASE_URL` to the pooled URL.
2. **R2:** create a bucket, bind a custom domain (enables CDN caching), set `NEXT_PUBLIC_MEDIA_ORIGIN`
   to it, create an API token with Object Read & Write, and set the `R2_*` variables.
   Add this CORS policy to the bucket (replace the origin):
   ```json
   [{ "AllowedOrigins": ["https://your-wedding-site.example"], "AllowedMethods": ["PUT"],
      "AllowedHeaders": ["content-type", "cache-control"], "MaxAgeSeconds": 86400 }]
   ```
3. **Admin:** set `ADMIN_PIN`. Changing it logs out every admin session.
4. Fill in every `PLACEHOLDER` in `config/wedding.config.ts` (names, dates, venues, coordinates).

Notes: files in `public/media` are cached for a year, so give them versioned names (`couple.v2.webp`).
Rate limits are per server instance and keyed on guest token (Indian carriers share one IP across many phones).
Admin changes reach guests within ~40 s (edge cache).
