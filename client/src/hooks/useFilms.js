import { useCallback, useEffect, useRef, useState } from 'react';
import { friendlyError, supabase } from '../lib/supabase';
import { useGenerationPolling } from './useGenerations';

const FILM_SELECT =
  '*, generations:media_generations(id, user_id, status, video_url, error, created_at)';

const withLatest = (film) => {
  const generations = [...(film.generations || [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { ...film, generations, latest: generations[0] || null };
};

export const filmStage = (film) => {
  const s = film?.latest?.status;
  if (s === 'queued' || s === 'in_progress') return 'filming';
  if (s === 'completed') return 'ready';
  return 'draft';
};

/** Runs `fn` at most once per `ms`, coalescing bursts of realtime events. */
function useDebounced(fn, ms = 250) {
  const timer = useRef(null);
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(), ms);
  }, [ms]);
}

/** The films being made in a room, kept live for everyone in it. */
export function useRoomFilms(roomId, selfId) {
  const [films, setFilms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const roomRef = useRef(roomId);
  roomRef.current = roomId;

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('films')
      .select(FILM_SELECT)
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (roomRef.current !== roomId) return;
    if (err) setError(friendlyError(err, 'Could not load this room’s films.'));
    else {
      setError(null);
      setFilms(data.map(withLatest));
    }
    setLoading(false);
  }, [roomId]);
  const refresh = useDebounced(load);

  useEffect(() => {
    setFilms([]);
    setLoading(true);
    setError(null);
    load();
    const channel = supabase
      .channel(`films:${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'films' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'media_generations' }, refresh)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId, load, refresh]);

  // Everyone watching a film helps move it along; the server throttles real checks.
  const activeIds = films.map((f) => f.latest).filter((g) => g && (g.status === 'queued' || g.status === 'in_progress')).map((g) => g.id);
  const applyGeneration = useCallback((gen) => {
    setFilms((prev) =>
      prev.map((f) =>
        f.id === gen.film_id
          ? withLatest({ ...f, generations: [gen, ...f.generations.filter((g) => g.id !== gen.id)] })
          : f,
      ),
    );
  }, []);
  const pollWarning = useGenerationPolling(activeIds, applyGeneration, refresh);

  const createFilm = useCallback(
    async (title) => {
      const { data, error: err } = await supabase
        .from('films')
        .insert({ room_id: roomId, created_by: selfId, title: title.trim() })
        .select(FILM_SELECT)
        .single();
      if (err) throw err;
      const film = withLatest(data);
      setFilms((prev) => [film, ...prev.filter((f) => f.id !== film.id)]);
      return film;
    },
    [roomId, selfId],
  );

  const updateFilm = useCallback(async (id, fields) => {
    const { data, error: err } = await supabase.from('films').update(fields).eq('id', id).select(FILM_SELECT).single();
    if (err) throw err;
    setFilms((prev) => prev.map((f) => (f.id === id ? withLatest(data) : f)));
    return data;
  }, []);

  const deleteFilm = useCallback(async (id) => {
    const { error: err } = await supabase.from('films').delete().eq('id', id);
    if (err) throw err;
    setFilms((prev) => prev.filter((f) => f.id !== id));
  }, []);

  return { films, loading, error, pollWarning, createFilm, updateFilm, deleteFilm, applyGeneration, reload: load };
}

/** What people have gathered for one film: notes and messages pulled from the conversation. */
export function useFilmContributions(filmId, selfId) {
  const [contributions, setContributions] = useState([]);
  const [loading, setLoading] = useState(false);
  const filmRef = useRef(filmId);
  filmRef.current = filmId;

  const load = useCallback(async () => {
    if (!filmId) return;
    const { data, error } = await supabase
      .from('film_contributions')
      .select('*, source:messages(id, sender_id, content, card_data, created_at)')
      .eq('film_id', filmId)
      .order('created_at', { ascending: true })
      .limit(200);
    if (filmRef.current !== filmId) return;
    if (!error) setContributions(data);
    setLoading(false);
  }, [filmId]);
  const refresh = useDebounced(load);

  useEffect(() => {
    setContributions([]);
    if (!filmId) return undefined;
    setLoading(true);
    load();
    const channel = supabase
      .channel(`film:${filmId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'film_contributions' }, refresh)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [filmId, load, refresh]);

  const addNote = useCallback(
    async (content) => {
      const { error } = await supabase.from('film_contributions').insert({ film_id: filmId, author_id: selfId, content: content.trim() });
      if (error) throw error;
      await load();
    },
    [filmId, selfId, load],
  );

  /** Pull chat messages into the film. Messages already included are skipped. */
  const addMessages = useCallback(
    async (messageIds) => {
      if (!messageIds.length) return 0;
      const { data, error } = await supabase
        .from('film_contributions')
        .upsert(
          messageIds.map((id) => ({ film_id: filmId, author_id: selfId, source_message_id: id })),
          { onConflict: 'film_id,source_message_id', ignoreDuplicates: true },
        )
        .select('id');
      if (error) throw error;
      await load();
      return data?.length ?? 0;
    },
    [filmId, selfId, load],
  );

  const remove = useCallback(async (id) => {
    const { error } = await supabase.from('film_contributions').delete().eq('id', id);
    if (error) throw error;
    setContributions((prev) => prev.filter((c) => c.id !== id));
  }, []);

  return { contributions, loading, addNote, addMessages, remove };
}
