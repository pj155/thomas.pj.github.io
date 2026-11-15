import { useState } from 'react';
import { friendlyError } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { MotifPicker } from './MotifPicker';
import { Badge } from './Motif';
import { ErrorNote, Spinner } from './ui';

const USERNAME_RE = /^[A-Za-z0-9_]{3,24}$/;

/** Shared by onboarding and the profile page. */
export function ProfileForm({ submitLabel, onSaved }) {
  const { profile, saveProfile } = useAuth();
  const { motifId, setMotif } = useTheme();
  const [username, setUsername] = useState(profile?.username || '');
  const [heritage, setHeritage] = useState(profile?.heritage || '');
  const [badge, setBadge] = useState(profile?.cultural_badge || motifId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  // Live preview: the whole interface follows the badge being chosen.
  const pickBadge = (id) => {
    setBadge(id);
    setMotif(id, { persist: false });
  };

  async function submit(e) {
    e.preventDefault();
    setSaved(false);
    const name = username.trim();
    if (!USERNAME_RE.test(name)) {
      setError('Usernames are 3–24 characters: letters, numbers and underscores.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveProfile({ username: name, heritage: heritage.trim() || null, cultural_badge: badge });
      setMotif(badge);
      setSaved(true);
      onSaved?.();
    } catch (err) {
      setError(friendlyError(err, 'Could not save your profile.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="username">Username</label>
          <input id="username" className="field" required maxLength={24} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="heritage">Roots or regions of interest <span className="normal-case">(optional)</span></label>
          <input id="heritage" className="field" maxLength={80} placeholder="e.g. Oaxaca · Kerala · Connemara" value={heritage} onChange={(e) => setHeritage(e.target.value)} />
        </div>
      </div>

      <fieldset>
        <legend className="label">Your badge &amp; motif</legend>
        <p className="mb-3 text-sm text-muted">
          Pick the symbol that speaks to you — your own heritage or one you admire. It appears beside your name and
          sets the look of your Convoy. You can change it any time.
        </p>
        <MotifPicker value={badge} onChange={pickBadge} />
      </fieldset>

      <div className="flex items-center gap-3 rounded-xl border border-line bg-bg/60 p-3">
        <Badge motifId={badge} size={44} />
        <div className="min-w-0">
          <p className="truncate font-medium">{username.trim() || 'your_name'}</p>
          <p className="truncate text-xs text-muted">{heritage.trim() || 'Citizen of the world'}</p>
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy && <Spinner />}
          {submitLabel}
        </button>
        {saved && <span role="status" className="text-sm text-accent">Saved.</span>}
      </div>
    </form>
  );
}
