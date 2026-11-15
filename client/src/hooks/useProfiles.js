import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const cache = new Map();
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

export function rememberProfiles(list) {
  let changed = false;
  (list || []).forEach((p) => {
    if (p?.id) {
      cache.set(p.id, p);
      changed = true;
    }
  });
  if (changed) notify();
}

const pending = new Set();
async function fetchMissing(ids) {
  const missing = [...new Set(ids)].filter((id) => id && !cache.has(id) && !pending.has(id));
  if (!missing.length) return;
  missing.forEach((id) => pending.add(id));
  const { data } = await supabase.from('profiles').select('id, username, cultural_badge, heritage').in('id', missing);
  missing.forEach((id) => pending.delete(id));
  rememberProfiles(data);
}

/** Shared profile cache: returns a lookup and loads anything not yet known. */
export function useProfiles(ids = []) {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  const key = ids.join(',');
  useEffect(() => {
    if (key) fetchMissing(key.split(','));
  }, [key]);
  return useCallback((id) => cache.get(id) || null, []);
}

/** The member directory (most recent members first). */
export function useDirectory(selfId) {
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    supabase
      .from('profiles')
      .select('id, username, cultural_badge, heritage')
      .neq('id', selfId)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data }) => {
        if (!active) return;
        rememberProfiles(data);
        setPeople(data || []);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selfId]);
  return { people, loading };
}
