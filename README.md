# Convoy

A meeting place for the world's traditions: live cross-cultural chat, keepable
"knowledge cards" for recipes, idioms, customs and stories, and **heritage
films that people make together out of their conversations**, filmed with the
Higgsfield API.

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
- **Films made together** — every room and direct message has a Films panel.
  1. Someone names a film.
  2. Anyone in the room gathers material: pull in the recent conversation, tap
     the film icon on a single message or card, or write a detail of their own.
  3. "Draft from what we gathered" turns that material into one scene
     description. Everyone can edit it, and pick style, length and frame.
  4. "Film it" sends the scene to Higgsfield. The finished film appears for
     everyone in the panel and is posted into the conversation, crediting each
     person whose words went in.
- **Studio** — a solo sketchbook: prompt, style tags, length (5/10/15 s),
  frame, optional reference image (image-to-video). Clips land in your journal
  and can be shared into any room.

## Setup

Requires Node 20 or newer.

```bash
npm install
cp .env.example .env
```

1. **Supabase** — create a project, open the SQL editor and run
   [`supabase/schema.sql`](supabase/schema.sql). It creates `profiles`,
   `messages`, `films`, `film_contributions` and `media_generations`, enables
   Row Level Security on all of them, and adds them to the Realtime
   publication. The file is safe to run again: **re-run it after pulling
   changes** to pick up new tables and columns.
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
   | `ANTHROPIC_API_KEY` | server | **Secret, optional.** Lets Claude write the scene draft from a room's material. Without it the material is stitched together for the room to edit |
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

### Going live with Higgsfield

1. Create an API key and secret in the Higgsfield console and add credit. The
   API is pay-as-you-go, billed per second of video.
2. In `.env` set `HIGGSFIELD_API_KEY`, `HIGGSFIELD_API_SECRET` and
   `HIGGSFIELD_MOCK=false`.
3. Run one real test (this generates one 5-second clip and spends credit):

   ```bash
   npm run higgsfield:check
   ```

   It prints the raw submit and status responses and tells you what went
   wrong: a rejected key, an unknown model id, no credit, or an input field
   the model does not accept.
4. Restart `npm run dev`.

The model is set with `HIGGSFIELD_T2V_MODEL` (default
`kling-video/v3.0/std/text-to-video`). The server sends `prompt`, `duration`
and `aspect_ratio`; add model-specific inputs such as resolution or audio with
`HIGGSFIELD_EXTRA_INPUT`. Field names and allowed durations differ per model,
so check the model's page in the Higgsfield docs. The image-to-video default
(`HIGGSFIELD_I2V_MODEL`) is unverified.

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

A shared film goes through the same pipeline via `POST /api/films/:id/generate`;
anyone in the room can follow its progress, and on completion the server posts
it into the room.

Limits: 2 jobs in progress and 20 submissions per hour per user, and one job at
a time per film.

## Privacy note on scene drafts

With `ANTHROPIC_API_KEY` set, drafting sends the film's title and the gathered
material (the notes and the specific messages people pulled in, with
usernames) to Anthropic. Nothing else from the conversation is sent, and
nothing is sent when the key is unset.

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
