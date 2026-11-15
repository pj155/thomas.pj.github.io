import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';

const ACTIVE = new Set(['queued', 'in_progress']);
const BASE_DELAY = 4_000;
const MAX_DELAY = 30_000;

/**
 * The user's video journal. Jobs still in flight are polled through the API
 * (which checks Higgsfield and saves progress); errors back off exponentially.
 */
export function useGenerations() {
  const [generations, setGenerations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pollWarning, setPollWarning] = useState(null);
  const failures = useRef(0);

  const upsert = useCallback((gen) => {
    setGenerations((prev) => {
      const exists = prev.some((g) => g.id === gen.id);
      return exists ? prev.map((g) => (g.id === gen.id ? gen : g)) : [gen, ...prev];
    });
  }, []);

  const reload = useCallback(async () => {
    try {
      setGenerations(await api.listGenerations());
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const activeKey = generations
    .filter((g) => ACTIVE.has(g.status))
    .map((g) => g.id)
    .join(',');

  useEffect(() => {
    if (!activeKey) return undefined;
    const ids = activeKey.split(',');
    let cancelled = false;
    let timer;

    const tick = async () => {
      const results = await Promise.allSettled(ids.map((id) => api.getGeneration(id)));
      if (cancelled) return;
      let failed = 0;
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') {
          upsert(r.value.generation);
          if (r.value.stale) failed += 1;
        } else if (r.reason?.status === 404) {
          setGenerations((prev) => prev.filter((g) => g.id !== ids[i]));
        } else {
          failed += 1;
        }
      });
      failures.current = failed ? failures.current + 1 : 0;
      setPollWarning(
        failures.current >= 3 ? 'Having trouble checking progress — still trying. Your videos are safe.' : null,
      );
      const delay = Math.min(BASE_DELAY * 2 ** Math.min(failures.current, 4), MAX_DELAY);
      timer = setTimeout(tick, document.hidden ? Math.max(delay, 15_000) : delay);
    };

    timer = setTimeout(tick, 1_500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeKey, upsert]);

  useEffect(() => {
    if (!activeKey) {
      failures.current = 0;
      setPollWarning(null);
    }
  }, [activeKey]);

  const create = useCallback(
    async (input) => {
      const gen = await api.createGeneration(input);
      upsert(gen);
      return gen;
    },
    [upsert],
  );

  const cancel = useCallback(async (id) => upsert(await api.cancelGeneration(id)), [upsert]);

  const remove = useCallback(async (id) => {
    const { error: err } = await supabase.from('media_generations').delete().eq('id', id);
    if (err) throw err;
    setGenerations((prev) => prev.filter((g) => g.id !== id));
  }, []);

  return { generations, loading, error, pollWarning, create, cancel, remove, reload };
}
