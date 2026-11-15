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
-- films
--   A film belongs to a room and is made together by the people in it.
--   `brief` is the shared scene description that gets sent to Higgsfield.
-- ---------------------------------------------------------------------------
create table if not exists public.films (
  id               uuid primary key default gen_random_uuid(),
  room_id          text not null check (char_length(room_id) between 1 and 80),
  created_by       uuid not null references public.profiles (id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 80),
  brief            text not null default '' check (char_length(brief) <= 1000),
  brief_updated_by uuid references public.profiles (id) on delete set null,
  style_tags       text[] not null default '{}' check (coalesce(array_length(style_tags, 1), 0) <= 6),
  duration         int not null default 5 check (duration in (5, 10, 15)),
  aspect_ratio     text not null default '16:9' check (aspect_ratio in ('16:9', '9:16', '1:1')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists films_room_idx on public.films (room_id, created_at desc);

alter table public.films enable row level security;

drop policy if exists "films: read in your rooms" on public.films;
create policy "films: read in your rooms"
  on public.films for select to authenticated
  using (public.can_access_room(room_id));

drop policy if exists "films: start in your rooms" on public.films;
create policy "films: start in your rooms"
  on public.films for insert to authenticated
  with check (created_by = auth.uid() and public.can_access_room(room_id));

-- Anyone in the room may edit the shared brief and settings.
drop policy if exists "films: edit in your rooms" on public.films;
create policy "films: edit in your rooms"
  on public.films for update to authenticated
  using (public.can_access_room(room_id))
  with check (public.can_access_room(room_id));

drop policy if exists "films: delete own" on public.films;
create policy "films: delete own"
  on public.films for delete to authenticated
  using (created_by = auth.uid());

-- A film cannot be moved to another room or re-attributed after creation.
create or replace function public.films_guard()
returns trigger
language plpgsql
as $$
begin
  new.room_id := old.room_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists films_guard on public.films;
create trigger films_guard before update on public.films
  for each row execute function public.films_guard();

-- ---------------------------------------------------------------------------
-- film_contributions
--   The raw material for a film: either a note someone wrote for it, or a
--   chat message pulled in from the conversation (source_message_id). For
--   pulled-in messages the text and author are always read from the message
--   itself, so nobody can put words in someone else's mouth.
-- ---------------------------------------------------------------------------
create table if not exists public.film_contributions (
  id                uuid primary key default gen_random_uuid(),
  film_id           uuid not null references public.films (id) on delete cascade,
  author_id         uuid not null references public.profiles (id) on delete cascade,
  content           text check (content is null or char_length(content) <= 600),
  source_message_id uuid references public.messages (id) on delete cascade,
  created_at        timestamptz not null default now(),
  constraint film_contributions_has_material
    check (source_message_id is not null or char_length(btrim(coalesce(content, ''))) > 0),
  constraint film_contributions_once_per_message unique (film_id, source_message_id)
);

create index if not exists film_contributions_film_idx
  on public.film_contributions (film_id, created_at);

-- security definer: checks the film (and message) against the caller's room access.
create or replace function public.can_access_film(film uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.films f
    where f.id = film and public.can_access_room(f.room_id)
  );
$$;

create or replace function public.message_in_film_room(message uuid, film uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.messages m
    join public.films f on f.room_id = m.room_id
    where m.id = message and f.id = film
  );
$$;

alter table public.film_contributions enable row level security;

drop policy if exists "contributions: read in your rooms" on public.film_contributions;
create policy "contributions: read in your rooms"
  on public.film_contributions for select to authenticated
  using (public.can_access_film(film_id));

drop policy if exists "contributions: add in your rooms" on public.film_contributions;
create policy "contributions: add in your rooms"
  on public.film_contributions for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.can_access_film(film_id)
    and (source_message_id is null or public.message_in_film_room(source_message_id, film_id))
  );

drop policy if exists "contributions: remove own" on public.film_contributions;
create policy "contributions: remove own"
  on public.film_contributions for delete to authenticated
  using (author_id = auth.uid());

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

drop policy if exists "media: delete own" on public.media_generations;
create policy "media: delete own"
  on public.media_generations for delete to authenticated
  using (user_id = auth.uid());

-- A generation made for a film is visible to everyone in that film's room.
alter table public.media_generations
  add column if not exists film_id uuid references public.films (id) on delete set null;

create index if not exists media_generations_film_idx
  on public.media_generations (film_id, created_at desc) where film_id is not null;

drop policy if exists "media: read own" on public.media_generations;
drop policy if exists "media: read own or your rooms' films" on public.media_generations;
create policy "media: read own or your rooms' films"
  on public.media_generations for select to authenticated
  using (user_id = auth.uid() or (film_id is not null and public.can_access_film(film_id)));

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
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'films'
  ) then
    alter publication supabase_realtime add table public.films;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'film_contributions'
  ) then
    alter publication supabase_realtime add table public.film_contributions;
  end if;
end $$;
