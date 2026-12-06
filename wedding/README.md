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
| `/ics/[event]` | Static calendar file per event ("Add to calendar" on iPhone/iPad; elsewhere the button opens Google Calendar). |
| `GET /api/messages?limit&cursor` | Feed + pinned (first page). Edge-cached 10 s, SWR 30 s. |
| `POST /api/messages` | `{client_id, guest_token, guest_name, content}`; idempotent on `client_id`. |
| `GET /api/photos?limit&cursor&event&mine` | Gallery. `mine=<guest_token>` is `no-store`. |
| `POST /api/photos` | Metadata after upload; URLs must be ones `/api/upload-url` issued for this guest, and the files must exist in storage (else 409). |
| `POST /api/upload-url` | Presigned PUTs for `original` (+`thumb`); MIME and exact size are signed. R2 keys are verified first (cached), so a bad key is named, not "no connection". |
| `GET /api/health` | For uptime monitors: 200 when the database answers and storage is configured, else 503. |
| `/api/admin/*` | `session` (login/logout), `messages`, `photos`, `export?format=json|csv|urls`, `storage-check` (Setup tab). |

## How it copes with weak signal

- Messages and photos go into persistent queues (localStorage; photo bytes in IndexedDB),
  so a drop or even closing the tab loses nothing. They flush on reconnect, tab focus and every 15 s,
  with exponential backoff + jitter. Chat and photos use separate queues so a slow upload never blocks a message.
- Photos are compressed in the browser (~2–3 MB original, ~300–400 KB thumbnail, EXIF/GPS stripped).
  Uploads go straight to R2 with an idle timeout, so slow-but-moving uploads aren't killed.
- Feeds poll only while the tab is visible (12 s chat / 30 s photos, ±20% jitter), and every guest hits
  the same URL, so the CDN answers almost all polls.

## Production setup

1. **Postgres:** create a database (Supabase or Neon) and set `DATABASE_URL` to the pooled URL.
   `db/schema.sql` is applied automatically on first use and again whenever it changes (idempotent, under a lock).
2. **R2:** create a bucket, bind a custom domain (enables CDN caching), set `NEXT_PUBLIC_MEDIA_ORIGIN`
   to it, create an API token with Object Read & Write, and set the `R2_*` variables.
   Add this CORS policy to the bucket (replace the origin):
   ```json
   [{ "AllowedOrigins": ["https://your-wedding-site.example"], "AllowedMethods": ["PUT"],
      "AllowedHeaders": ["content-type", "cache-control"], "MaxAgeSeconds": 86400 }]
   ```
3. **Admin:** set `ADMIN_PIN` (8+ characters, letters and digits). Changing it logs out every admin session.
   Then open `/admin` → **Setup** → **Check photo storage**: it does a real test upload and names any wrong setting.
4. Fill in every `PLACEHOLDER` in `config/wedding.config.ts` (names, dates, venues, coordinates).

Notes: files in `public/media` are cached for a year, so give them versioned names (`couple.v2.webp`).
Admin changes reach guests within ~40 s (edge cache).

## Hardening notes

- **Rate limits:** guest writes are limited per guest token and per server instance (Indian carriers and venue
  Wi-Fi put hundreds of phones behind one IP, so per-IP limits would block real guests). Admin login is limited
  in the database, shared by every instance: 8 tries per IP and 50 wrong PINs overall per 15 minutes.
- **Admin sessions** are HMAC-signed with a key derived from the PIN and a server secret (`ADMIN_SESSION_SECRET`,
  or the database URL if unset), so a copied cookie can't be used to guess the PIN. Admin changes also need a
  same-origin request.
- **The couple's identity** is reserved: guests can't post with the announcement token or as "Mathews & Sona"
  (any spelling); real announcements carry `is_official` and a "Couple" badge.
- **Failures:** queries time out after 8 s (`DB_QUERY_TIMEOUT_MS`); connection trouble, overload, timeouts and
  storage outages return 503 with `Retry-After`, which the phone queues retry. Unexpected errors are a generic
  500 (details only in the server log). Every API route has a 15 s `maxDuration`.
- **Tests:** `npm test` runs the edge-case suite (`tests/hardening.test.ts`) against a real Postgres engine:
  XSS/SQL payloads, NUL and bidi characters, Malayalam joiners, length limits in characters, malformed and
  oversized JSON, concurrent retries, 1,500-row pagination under inserts, upload tampering, forged sessions,
  cross-site admin requests, shared login limits, outages and cache headers.

## Malayalam type and the cross

- Malayalam text uses **Rachana** (traditional orthography; Rachana Akshara Vedi / Swathanthra Malayalam Computing, SIL Open Font License 1.1, see `app/fonts/Rachana-LICENSE.txt`). It is self-hosted, applied only to Malayalam characters (`unicode-range`), and loads with `font-display: swap`, so text shows at once on a slow connection.
- Malayalam event names live in `config/wedding.config.ts` (`malayalamSublabel`). Compound words are written as one word, as in print.
- The invite's emblem is the Mar Thoma Sliva (St. Thomas Cross), drawn as an SVG in `components/icons.tsx` (`StThomasCross`).

## Sharing

- **Share invite** (in the invite's quick actions) opens a sheet: WhatsApp, Instagram, X (Twitter), Facebook, Messenger and Copy link (plus the phone's own share menu where available). It always shares the plain site link, never the guest's personal `?to=` link. Links are built in `lib/share.ts`.
- Instagram has no web share link, so that button copies the link and opens the phone's share menu, where Instagram is listed. Messenger opens its app's "send to" screen on phones; on computers it copies the link and opens messenger.com.
- Link previews (WhatsApp, Facebook, Messenger, X) use `app/opengraph-image.tsx`, a 1200×630 card rendered at build time with Cormorant Garamond (OFL, `app/fonts/CormorantGaramond-LICENSE.txt`). Brand marks in `components/brand-icons.tsx` come from Simple Icons (CC0).

## Guest experience

- **Welcome screen** (`components/WelcomeGate.tsx`): on a guest's first visit to any guest page it asks their name (prefilled from a personal `?to=` link). The name greets them on the invite ("Dear …,") and signs their wishes and photos, so they type it once. "Skip for now" is remembered; "Not you? Change name" / "Add your name" on the invite reopens it. Never shown on `/admin`.
- **Event cards** show the name, Malayalam name and date; venue, notes, Directions and Add to calendar sit in a "Venue & directions" dropdown (`<details>`, works before scripts load). The next event carries an "Up next" badge.
- **Motion** is CSS only (`app/globals.css`): entrance fades, sliding share sheet, ticking countdown, smooth dropdowns, cards that rise in on scroll. All of it is turned off for people who choose reduced motion on their phone.
- Shared button and input styles live in `components/ui.ts` (48px tap targets; 16px text in inputs so iPhones don't zoom).
