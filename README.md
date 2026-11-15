# Convoy

A meeting place for the world's traditions: live cross-cultural chat, keepable
"knowledge cards" for recipes, idioms, customs and stories, and a studio that
turns descriptions of festivals, landscapes and crafts into short cinematic
clips with the Higgsfield API.

| Layer | Stack |
| --- | --- |
| Client (`client/`) | React 18 + Vite, Tailwind CSS, Framer Motion, Lucide icons |
| Server (`server/`) | Node 20+, Express — the only place the Higgsfield and service-role keys live |
| Data | Supabase: Postgres + Auth (email/password) + Realtime |
| Deploy | Vercel (`vercel.json`): static client + the Express app as one serverless function |

## Features

- **Accounts & cultural passport** — email/password sign-up, then an onboarding
  step where you choose a username, your roots or regions of interest, and a
  badge. The badge sets the motif of the whole interface.
- **Five motifs** — Knotwork, Zellij, Ink & Wave, Stepped Weave and Kolam. Each
  is a set of design tokens (`client/src/index.css`) plus an SVG pattern and
  glyph (`client/src/lib/motifs.jsx`). Switch any time from the palette button.
- **Exchange** — five public rooms and one-to-one direct messages, live over
  Supabase Realtime. "Meet someone new" pairs you with a member whose badge
  differs from yours and offers a conversation starter.
- **Knowledge cards** — structured Recipe / Idiom / Custom / Story cards posted
  into a room. Every card is also listed in the room's "Kept" panel so it is
  not lost in the scroll.
- **Studio** — prompt, style tags, length (5/10/15 s), frame, optional
  reference image (image-to-video). Jobs are tracked in `media_generations`,
  appear in your journal, and finished clips can be shared into any room.

## Setup

Requires Node 20 or newer.

```bash
npm install
cp .env.example .env
```

1. **Supabase** — create a project, open the SQL editor and run
   [`supabase/schema.sql`](supabase/schema.sql). It creates `profiles`,
   `messages` and `media_generations`, enables Row Level Security on all
   three, and adds `messages` to the Realtime publication.
2. **Environment** — fill in `.env` (one file at the repository root, read by
   both client and server):

   | Variable | Used by | Notes |
   | --- | --- | --- |
   | `VITE_SUPABASE_URL` | client + server | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | client | Public anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | server | **Secret.** Verifies sessions and writes generation rows |
   | `HIGGSFIELD_API_KEY` | server | **Secret.** Key id (or the whole `id:secret` pair) |
   | `HIGGSFIELD_API_SECRET` | server | **Secret.** Key secret, if not included above |
   | `HIGGSFIELD_T2V_MODEL` / `HIGGSFIELD_I2V_MODEL` | server | Optional model ids — see the note below |
   | `HIGGSFIELD_MOCK` | server | `true` simulates generation without calling Higgsfield |
   | `PUBLIC_API_URL` + `HIGGSFIELD_WEBHOOK_SECRET` | server | Optional: enable completion webhooks |
   | `CLIENT_ORIGIN` | server | Allowed browser origin(s) when client and API are on different hosts |

3. **Run**

   ```bash
   npm run dev
   ```

   Client on http://localhost:5173, API on http://localhost:3001 (Vite proxies `/api`).

   ```bash
   npm test
   ```

   runs the server test suite (API routes against an in-memory Supabase fake, and the Higgsfield client).

### Before your first real generation

The Higgsfield integration was written against the publicly described request
lifecycle (submit to `https://api.higgsfield.ai/<model_id>` → `request_id` →
poll `/requests/<id>/status`, authenticated with `Authorization: Key id:secret`)
but **has not been exercised against the live API**. Check two things in your
Higgsfield console:

- the model ids — the defaults (`kling-video/v2.5-turbo/pro/text-to-video`,
  `higgsfield-ai/dop/standard`) may not match your account's catalogue;
- the input field names for that model — the server sends `prompt`,
  `duration`, `aspect_ratio` and (image-to-video) `image_url`
  (`server/src/routes/generations.js`).

Use `HIGGSFIELD_MOCK=true` to try the whole flow without credits.

## How generation works

```
browser ──POST /api/generations──▶ Express ──submit──▶ Higgsfield
   │                                  │ insert row (queued)
   │◀─────────── 202 + row ───────────┘
   └─ GET /api/generations/:id every few seconds
                                      └─ status check ─▶ Higgsfield
                                         update row (in_progress → completed + video_url)
```

Polling is driven by the browser so nothing depends on a long-lived server
process — it works unchanged on serverless. The server throttles upstream
checks, retries transient failures with backoff, never overwrites a final
state, and marks jobs that never finish as failed after 20 minutes. The
optional webhook only triggers a status re-check; its payload is never trusted.

Limits: 2 jobs in progress and 20 submissions per hour, per user.

## Deploying to Vercel

Import the repository, leave the root directory as `/`, and add the variables
above in Project Settings → Environment Variables (the `VITE_` ones are needed
at build time). `vercel.json` builds `client/` and routes `/api/*` to
`api/index.js`, which wraps the Express app. In Supabase → Authentication → URL
Configuration, set the Site URL to your Vercel domain.

## Not included yet

- In-chat translation (needs a translation provider).
- Unread indicators for direct messages.
- Uploading a reference image — image-to-video takes a public link.
