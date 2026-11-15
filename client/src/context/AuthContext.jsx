import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useTheme } from './ThemeContext';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { setMotif, hasStoredChoice } = useTheme();
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | signedOut | needsProfile | ready | error
  const [error, setError] = useState(null);

  const userId = session?.user?.id || null;

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (!data.session) setStatus('signedOut');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setProfile(null);
        setStatus('signedOut');
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const loadProfile = useCallback(async () => {
    if (!userId) return;
    setError(null);
    const { data, error: err } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (err) {
      setError(err);
      setStatus('error');
      return;
    }
    setProfile(data);
    setStatus(data ? 'ready' : 'needsProfile');
    // The badge sets the look of the app unless the person picked a theme themselves.
    if (data && !hasStoredChoice()) setMotif(data.cultural_badge, { persist: false });
  }, [userId, setMotif, hasStoredChoice]);

  useEffect(() => {
    if (userId) {
      setStatus((s) => (s === 'ready' ? s : 'loading'));
      loadProfile();
    }
  }, [userId, loadProfile]);

  const saveProfile = useCallback(
    async (fields) => {
      const { data, error: err } = await supabase
        .from('profiles')
        .upsert({ id: userId, ...fields })
        .select()
        .single();
      if (err) throw err;
      setProfile(data);
      setStatus('ready');
      return data;
    },
    [userId],
  );

  const value = useMemo(
    () => ({
      session,
      user: session?.user || null,
      profile,
      status,
      error,
      saveProfile,
      reload: loadProfile,
      signOut: () => supabase.auth.signOut(),
    }),
    [session, profile, status, error, saveProfile, loadProfile],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
