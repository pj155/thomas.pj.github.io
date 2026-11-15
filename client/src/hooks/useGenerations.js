import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';

const ACTIVE = new Set(['queued', 'in_progress']);
const BASE_DELAY = 4_000;
const MAX_DELAY = 30_000;

/**
 * Polls in-flight jobs through the API (which checks Higgsfield and saves
 * progress). Backs off exponentially on errors and slows down in hidden tabs.
 * Returns a warning string after repeated failures, else null.
 */
export function useGenerationPolling(activeIds, onUpdate, onGone) {
  const [warning, setWarning] = useState(null);
  const failures = useRef(0);
  const handlers = useRef({ onUpdate, onGone });
  handlers.current = { onUpdate, onGone };
  const activeKey = [...activeIds].sort().join(',');

  useEffect(() => {
    if (!activeKey) {
      failures.current = 0;
      setWarning(null);
      return undefined;
    }
    const ids = activeKey.split(',');
    let cancelled = false;
    let timer;

    const tick = async () => {
      const results = await Promise.allSettled(ids.map((id) => api.getGeneration(id)));
      if (cancelled) return;
      let failed = 0;
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') {
          handlers.current.onUpdate(r.value.generation);
          if (r.value.stale) failed += 1;
        } else if (r.reason?.status === 404) {
          handlers.current.onGone?.(ids[i]);
        } else {
          failed += 1;
        }
      });
      failures.current = failed ? failures.current + 1 : 0;
      setWarning(failures.current >= 3 ? 'Having trouble checking progress — still trying. Your videos are safe.' : null);
      const delay = Math.min(BASE_DELAY * 2 ** Math.min(failures.current, 4), MAX_DELAY);
      timer = setTimeout(tick, document.hidden ? Math.max(delay, 15_000) : delay);
    };

    timer = setTimeout(tick, 1_500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeKey]);

  return warning;
}

/**
 * The user's video journal. Jobs still in flight are polled through the API
 * (which checks Higgsfield and saves progress); errors back off exponentially.
 */
export function useGenerations() {
  const [generations, setGenerations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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

  const activeIds = generations.filter((g) => ACTIVE.has(g.status)).map((g) => g.id);
  const drop = useCallback((id) => setGenerations((prev) => prev.filter((g) => g.id !== id)), []);
  const pollWarning = useGenerationPolling(activeIds, upsert, drop);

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
