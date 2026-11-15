-- Convoy — Supabase schema
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to re-run.

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  username       text not null unique
                 check (char_length(username) between 3 and 24 and username ~ '^[A-Za-z0-9_]+$'),
  cultural_badge text not null default 'knot'
                 check (cultural_badge in ('knot', 'zellij', 'sumi', 'andes', 'kolam')),
  heritage       text check (heritage is null or char_length(heritage) <= 80),
  created_at     timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: readable by signed-in users" on public.profiles;
create policy "profiles: readable by signed-in users"
  on public.profiles for select to authenticated
  using (true);

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own"
  on public.profiles for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- messages
--   room_id is either a public room slug ("commons") or a direct-message room
--   "dm:<uuid>:<uuid>" (the two participant ids, sorted).
--   card_data holds a structured Cultural Knowledge Card or a shared video.
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  sender_id  uuid not null references public.profiles (id) on delete cascade,
  room_id    text not null check (char_length(room_id) between 1 and 80),
  content    text not null default '' check (char_length(content) <= 4000),
  card_data  jsonb,
  created_at timestamptz not null default now(),
  constraint messages_not_empty check (char_length(btrim(content)) > 0 or card_data is not null),
  constraint messages_card_size check (card_data is null or pg_column_size(card_data) <= 16384)
);

create index if not exists messages_room_created_idx
  on public.messages (room_id, created_at desc);
create index if not exists messages_room_cards_idx
  on public.messages (room_id, created_at desc) where card_data is not null;

-- True when the current user may see / post in a room.
create or replace function public.can_access_room(room text)
returns boolean
language sql
stable
as $$
  select case
    when room like 'dm:%'
      then auth.uid()::text = any (string_to_array(substr(room, 4), ':'))
    else true
  end;
$$;

alter table public.messages enable row level security;

drop policy if exists "messages: read rooms you belong to" on public.messages;
create policy "messages: read rooms you belong to"
  on public.messages for select to authenticated
  using (public.can_access_room(room_id));

drop policy if exists "messages: send as yourself" on public.messages;
create policy "messages: send as yourself"
  on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_access_room(room_id));

drop policy if exists "messages: delete own" on public.messages;
create policy "messages: delete own"
  on public.messages for delete to authenticated
  using (sender_id = auth.uid());

-- ---------------------------------------------------------------------------
-- media_generations
--   Rows are written only by the Convoy API (service role) after it has
--   verified the caller. Users can read and delete their own.
-- ---------------------------------------------------------------------------
create table if not exists public.media_generations (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  prompt       text not null check (char_length(prompt) between 3 and 1000),
  video_url    text,
  status       text not null default 'queued'
               check (status in ('queued', 'in_progress', 'completed', 'failed', 'nsfw', 'canceled')),
  style_tags   text[] not null default '{}',
  duration     int,
  aspect_ratio text,
  source_image text,
  model        text,
  request_id   text,
  error        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists media_generations_user_idx
  on public.media_generations (user_id, created_at desc);
create unique index if not exists media_generations_request_idx
  on public.media_generations (request_id) where request_id is not null;

alter table public.media_generations enable row level security;

drop policy if exists "media: read own" on public.media_generations;
create policy "media: read own"
  on public.media_generations for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "media: delete own" on public.media_generations;
create policy "media: delete own"
  on public.media_generations for delete to authenticated
  using (user_id = auth.uid());

-- No insert/update policies on purpose: only the service role (which bypasses
-- RLS) creates and updates generations.

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'media_generations'
  ) then
    alter publication supabase_realtime add table public.media_generations;
  end if;
end $$;
