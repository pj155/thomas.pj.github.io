import { useState } from 'react';
import { motion } from 'framer-motion';
import { Clapperboard, MessagesSquare, ScrollText } from 'lucide-react';
import { friendlyError, supabase } from '../lib/supabase';
import { ErrorNote, Logo, Spinner } from '../components/ui';
import { MotifBand } from '../components/Motif';
import { MOTIF_LIST } from '../lib/motifs';
import { useTheme } from '../context/ThemeContext';
import { Badge } from '../components/Motif';

const POINTS = [
  { icon: MessagesSquare, text: 'Talk live with people from other traditions.' },
  { icon: ScrollText, text: 'Trade recipes, idioms and customs as keepable cards.' },
  { icon: Clapperboard, text: 'Bring festivals and landscapes to life as short films.' },
];

export default function AuthPage() {
  const { motifId, setMotif } = useTheme();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const isSignUp = mode === 'signup';

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (isSignUp && password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      if (isSignUp) {
        const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password });
        if (err) throw err;
        if (!data.session) {
          setNotice('Check your inbox to confirm your email, then sign in.');
          setMode('signin');
          setPassword('');
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 px-4 py-10 md:grid-cols-2">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
        <Logo className="text-3xl" />
        <h1 className="mt-6 text-4xl leading-tight sm:text-5xl">Every culture has something to teach.</h1>
        <p className="mt-4 max-w-md text-muted">
          Convoy is a meeting place for the world&rsquo;s traditions — a table where knowledge is shared, kept and
          celebrated.
        </p>
        <ul className="mt-6 space-y-3">
          {POINTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 text-sm">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/10 text-accent">
                <Icon size={16} aria-hidden="true" />
              </span>
              {text}
            </li>
          ))}
        </ul>
        <div className="mt-8">
          <p className="label">Try a motif</p>
          <div className="flex gap-2">
            {MOTIF_LIST.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMotif(m.id)}
                aria-label={`${m.name} motif`}
                aria-pressed={motifId === m.id}
                className={`rounded-full p-0.5 transition-transform hover:scale-110 ${motifId === m.id ? 'ring-2 ring-accent' : ''}`}
              >
                <Badge motifId={m.id} size={34} />
              </button>
            ))}
          </div>
        </div>
      </motion.div>

      <motion.div
        className="card overflow-hidden"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.1 }}
      >
        <MotifBand />
        <form onSubmit={submit} className="space-y-4 p-6" noValidate={false}>
          <h2 className="text-2xl">{isSignUp ? 'Join the convoy' : 'Welcome back'}</h2>
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" required autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={isSignUp ? 8 : undefined}
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              className="field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {isSignUp && <p className="mt-1 text-xs text-muted">At least 8 characters.</p>}
          </div>
          <ErrorNote>{error}</ErrorNote>
          {notice && (
            <p role="status" className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm">
              {notice}
            </p>
          )}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy && <Spinner />}
            {isSignUp ? 'Create account' : 'Sign in'}
          </button>
          <p className="text-center text-sm text-muted">
            {isSignUp ? 'Already have an account?' : 'New to Convoy?'}{' '}
            <button
              type="button"
              className="font-medium text-accent underline-offset-2 hover:underline"
              onClick={() => {
                setMode(isSignUp ? 'signin' : 'signup');
                setError(null);
              }}
            >
              {isSignUp ? 'Sign in' : 'Create one'}
            </button>
          </p>
        </form>
      </motion.div>
    </div>
  );
}
