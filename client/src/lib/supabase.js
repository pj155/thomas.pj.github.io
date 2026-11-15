import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured =
  typeof url === 'string' && /^https?:\/\//.test(url) && !url.includes('YOUR-PROJECT') && !!anonKey;

export const supabase = isSupabaseConfigured ? createClient(url, anonKey) : null;

/** Turn a Supabase/PostgREST error into a sentence a person can act on. */
export function friendlyError(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  const msg = String(error.message || '');
  if (error.code === '23505') return 'That name is already taken.';
  if (error.code === '42501') return 'You do not have permission to do that.';
  if (['42P01', 'PGRST205', 'PGRST200', '42703', 'PGRST204'].includes(error.code)) {
    return 'The database is missing tables. Run the latest supabase/schema.sql in your Supabase SQL editor.';
  }
  if (/invalid login credentials/i.test(msg)) return 'That email and password do not match.';
  if (/already registered/i.test(msg)) return 'An account with that email already exists. Try signing in.';
  if (/email not confirmed/i.test(msg)) return 'Confirm your email address first — check your inbox.';
  if (/failed to fetch|network/i.test(msg)) return 'Could not reach the server. Check your connection.';
  if (/rate limit/i.test(msg)) return 'Too many attempts. Wait a minute and try again.';
  return msg && msg.length < 140 ? msg : fallback;
}
