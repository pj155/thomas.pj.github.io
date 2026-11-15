import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Ban, Clapperboard, Film, MessageSquareQuote, MessagesSquare, Plus, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { api } from '../lib/api';
import { safeMediaUrl } from '../lib/messages';
import { friendlyError } from '../lib/supabase';
import { filmStage } from '../hooks/useFilms';
import { Badge } from './Motif';
import { ErrorNote, Spinner, timeLabel } from './ui';

const STYLE_TAGS = ['Golden hour', 'Documentary', '35mm film', 'Tracking shot', 'Slow push-in', 'Aerial sweep', 'Handheld', 'Slow motion', 'Candlelit', 'Misty dawn'];
const STAGE = {
  draft: { label: 'In the making', tone: 'bg-ink/5 text-muted' },
  filming: { label: 'Filming…', tone: 'bg-accent/15 text-accent' },
  ready: { label: 'Finished', tone: 'bg-accent text-white' },
};
const errorText = (err, fallback) => (err?.status || err?.code === 'network' || err?.code === 'timeout' ? err.message : friendlyError(err, fallback));

/** Plain-text preview of a contribution (a note, or a message/card pulled from the chat). */
export function contributionPreview(c) {
  if (!c.source_message_id) return c.content || '';
  const m = c.source;
  if (!m) return '';
  const card = m.card_data;
  const cardText = card && card.type !== 'video' ? [card.title, card.body].filter(Boolean).join(' — ') : '';
  return [m.content, cardText].filter(Boolean).join(' ');
}

function StagePill({ film }) {
  const stage = STAGE[filmStage(film)];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${stage.tone}`}>{stage.label}</span>;
}

function FilmList({ state, onOpen, profileOf }) {
  const { films, loading, error, createFilm } = state;
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setFormError(null);
    try {
      const film = await createFilm(title);
      setTitle('');
      onOpen(film.id);
    } catch (err) {
      setFormError(errorText(err, 'Could not start the film.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h3 className="mb-1 flex items-center gap-2 text-xl">
        <Clapperboard size={18} className="text-accent" aria-hidden="true" /> Films from this room
      </h3>
      <p className="mb-3 text-xs text-muted">
        Turn what you are talking about into a short heritage film. Everyone here can add to it.
      </p>
      <form onSubmit={submit} className="mb-4 flex gap-2">
        <label htmlFor="new-film" className="sr-only">Title for a new film</label>
        <input id="new-film" className="field" maxLength={80} placeholder="Name a new film…" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="btn-primary shrink-0" disabled={busy || !title.trim()}>
          {busy ? <Spinner /> : <Plus size={16} aria-hidden="true" />} Start
        </button>
      </form>
      <ErrorNote className="mb-3">{formError || error}</ErrorNote>
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> Loading…</p>
      ) : films.length === 0 && !error ? (
        <div className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">
          <p className="font-medium text-ink">No films here yet.</p>
          <ol className="mt-2 list-decimal space-y-1 pl-4">
            <li>Name a film above.</li>
            <li>Pull in messages from the conversation, or add your own details.</li>
            <li>Shape the scene together, then film it.</li>
          </ol>
        </div>
      ) : (
        <ul className="space-y-2">
          {films.map((f) => {
            const src = filmStage(f) === 'ready' ? safeMediaUrl(f.latest.video_url) : null;
            return (
              <li key={f.id}>
                <button type="button" onClick={() => onOpen(f.id)} className="block w-full overflow-hidden rounded-xl border border-line bg-surface text-left transition-colors hover:border-accent">
                  {src && <video src={src} muted playsInline preload="metadata" className="aspect-video w-full bg-black object-cover" />}
                  <span className="flex items-center gap-2 p-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-lg leading-snug">{f.title}</span>
                      <span className="block truncate text-xs text-muted">
                        Started by {profileOf(f.created_by)?.username || 'someone'} · {timeLabel(f.created_at)}
                      </span>
                    </span>
                    <StagePill film={f} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FilmWorkspace({ film, state, material, recentMessages, profileOf, selfId, onBack }) {
  const { updateFilm, deleteFilm, applyGeneration, pollWarning } = state;
  const { contributions, loading, addNote, addMessages, remove } = material;
  const [note, setNote] = useState('');
  const [brief, setBrief] = useState(film.brief);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  // Follow other people's edits to the scene unless I am mid-edit myself.
  useEffect(() => {
    if (!dirty) setBrief(film.brief);
  }, [film.brief, dirty]);

  const stage = filmStage(film);
  const latest = film.latest;
  const src = stage === 'ready' ? safeMediaUrl(latest.video_url) : null;
  const failed = latest && ['failed', 'nsfw', 'canceled'].includes(latest.status);
  const included = new Set(contributions.map((c) => c.source_message_id).filter(Boolean));
  const pullable = recentMessages.filter((m) => m.card_data?.type !== 'video' && !included.has(m.id)).slice(-12);
  const credits = [...new Set(contributions.map((c) => profileOf(c.source?.sender_id || c.author_id)?.username).filter(Boolean))];

  const run = (name, fn) => async (e) => {
    e?.preventDefault();
    setBusy(name);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const saveBrief = async () => {
    await updateFilm(film.id, { brief: brief.trim(), brief_updated_by: selfId });
    setDirty(false);
  };

  const submitNote = run('note', async () => {
    if (!note.trim()) return;
    await addNote(note);
    setNote('');
  });

  const pullRecent = run('pull', async () => {
    const added = await addMessages(pullable.map((m) => m.id));
    setNotice(added ? `Pulled in ${added} message${added === 1 ? '' : 's'} from the conversation.` : 'Everything recent is already in.');
  });

  const draft = run('draft', async () => {
    const { film: updated, source } = await api.draftFilm(film.id);
    setDirty(false);
    setBrief(updated.brief);
    await state.reload();
    setNotice(source === 'ai' ? 'Drafted from what you gathered. Edit it until it feels right.' : 'Stitched together from what you gathered. Shape it into a single scene.');
  });

  const filmIt = run('film', async () => {
    if (dirty) await saveBrief();
    applyGeneration(await api.generateFilm(film.id));
  });

  const cancel = run('cancel', async () => applyGeneration(await api.cancelGeneration(latest.id)));
  const toggleTag = (t) => {
    const tags = film.style_tags.includes(t) ? film.style_tags.filter((x) => x !== t) : [...film.style_tags, t].slice(0, 6);
    return run('settings', () => updateFilm(film.id, { style_tags: tags }))();
  };

  return (
    <div className="space-y-5">
      <div>
        <button type="button" className="btn-quiet -ml-2 mb-1" onClick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" /> All films
        </button>
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 break-words text-2xl leading-tight">{film.title}</h3>
          <StagePill film={film} />
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {(notice || pollWarning) && (
        <p role="status" className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm">{notice || pollWarning}</p>
      )}

      {(stage !== 'draft' || failed) && (
        <section aria-label="The film">
          <div className="overflow-hidden rounded-xl border border-line bg-ink/90">
            {src ? (
              <video src={src} controls playsInline preload="metadata" className="aspect-video w-full" />
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 p-4 text-center text-sm text-white/85">
                {stage === 'filming' ? (
                  <>
                    <Spinner size={22} />
                    <span>{latest.status === 'queued' ? 'In the queue…' : 'Filming…'}</span>
                    <span className="text-xs text-white/60">It will appear here and in the conversation for everyone.</span>
                  </>
                ) : (
                  <>
                    <Ban size={22} aria-hidden="true" />
                    <span>{latest.error || (latest.status === 'canceled' ? 'Canceled.' : 'That attempt did not work.')}</span>
                  </>
                )}
              </div>
            )}
          </div>
          {src && credits.length > 0 && <p className="mt-2 text-xs text-muted">Made together by {credits.join(', ')}</p>}
          {stage === 'filming' && latest.user_id === selfId && (
            <button type="button" className="btn-ghost mt-2 py-1.5" onClick={cancel} disabled={!!busy}>
              {busy === 'cancel' && <Spinner />} Cancel
            </button>
          )}
        </section>
      )}

      <section aria-labelledby="material-title">
        <h4 id="material-title" className="label">1 · What goes in</h4>
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> Loading…</p>
        ) : contributions.length === 0 ? (
          <p className="text-sm text-muted">
            Nothing yet. Pull in the conversation, tap <Film size={13} className="inline" aria-label="Add to film" /> on any message, or write a detail below.
          </p>
        ) : (
          <ul className="space-y-2">
            {contributions.map((c) => {
              const who = profileOf(c.source?.sender_id || c.author_id);
              const mine = c.author_id === selfId;
              return (
                <motion.li key={c.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-2 rounded-lg border border-line bg-surface p-2">
                  <Badge motifId={who?.cultural_badge} size={22} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 text-xs text-muted">
                      <span className="truncate font-medium text-ink">{who?.username || 'Traveller'}</span>
                      {c.source_message_id && (
                        <span className="flex shrink-0 items-center gap-0.5"><MessageSquareQuote size={11} aria-hidden="true" /> said in chat</span>
                      )}
                    </p>
                    <p className="line-clamp-4 whitespace-pre-wrap break-words text-sm">{contributionPreview(c)}</p>
                  </div>
                  {mine && (
                    <button type="button" className="h-fit rounded p-1 text-muted hover:text-red-700" aria-label="Remove from film" onClick={run('remove', () => remove(c.id))}>
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </motion.li>
              );
            })}
          </ul>
        )}
        <form onSubmit={submitNote} className="mt-2 flex gap-2">
          <label htmlFor="film-note" className="sr-only">Add a detail</label>
          <input id="film-note" className="field" maxLength={600} placeholder="Add a detail: a place, a garment, a moment…" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="submit" className="btn-ghost shrink-0" disabled={busy === 'note' || !note.trim()} aria-label="Add detail">
            {busy === 'note' ? <Spinner /> : <Plus size={16} aria-hidden="true" />}
          </button>
        </form>
        <button type="button" className="btn-ghost mt-2 w-full" onClick={pullRecent} disabled={!!busy || !pullable.length}>
          {busy === 'pull' ? <Spinner /> : <MessagesSquare size={15} aria-hidden="true" />}
          {pullable.length ? `Pull in the last ${pullable.length} message${pullable.length === 1 ? '' : 's'}` : 'Conversation already pulled in'}
        </button>
      </section>

      <section aria-labelledby="scene-title">
        <h4 id="scene-title" className="label">2 · The scene</h4>
        <button type="button" className="btn-ghost mb-2 w-full" onClick={draft} disabled={!!busy || !contributions.length}>
          {busy === 'draft' ? <Spinner /> : <Wand2 size={15} aria-hidden="true" />}
          {busy === 'draft' ? 'Writing…' : film.brief ? 'Redraft from what we gathered' : 'Draft from what we gathered'}
        </button>
        <label htmlFor="film-brief" className="sr-only">Scene description</label>
        <textarea
          id="film-brief"
          className="field"
          rows={6}
          maxLength={1000}
          placeholder="Describe what the camera sees. Anyone in the room can edit this."
          value={brief}
          onChange={(e) => {
            setBrief(e.target.value);
            setDirty(true);
          }}
        />
        <div className="mt-1 flex items-center gap-2 text-xs text-muted">
          <span className="min-w-0 flex-1 truncate">
            {dirty
              ? 'Unsaved changes'
              : film.brief_updated_by
                ? `Last shaped by ${profileOf(film.brief_updated_by)?.username || 'someone'}`
                : 'Shared with everyone in the room'}
          </span>
          <span>{brief.length}/1000</span>
          {dirty && (
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={run('save', saveBrief)} disabled={!!busy}>
              {busy === 'save' && <Spinner size={12} />} Save
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Style">
          {STYLE_TAGS.map((t) => (
            <button key={t} type="button" aria-pressed={film.style_tags.includes(t)} onClick={() => toggleTag(t)} className={`chip ${film.style_tags.includes(t) ? 'chip-on' : ''}`}>
              {t}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="film-duration">Length</label>
            <select id="film-duration" className="field" value={film.duration} onChange={(e) => run('settings', () => updateFilm(film.id, { duration: Number(e.target.value) }))()}>
              <option value={5}>5 seconds</option>
              <option value={10}>10 seconds</option>
              <option value={15}>15 seconds</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="film-aspect">Frame</label>
            <select id="film-aspect" className="field" value={film.aspect_ratio} onChange={(e) => run('settings', () => updateFilm(film.id, { aspect_ratio: e.target.value }))()}>
              <option value="16:9">Wide 16:9</option>
              <option value="9:16">Tall 9:16</option>
              <option value="1:1">Square 1:1</option>
            </select>
          </div>
        </div>
      </section>

      <section aria-labelledby="film-it-title">
        <h4 id="film-it-title" className="label">3 · Film it</h4>
        <button type="button" className="btn-primary w-full" onClick={filmIt} disabled={!!busy || stage === 'filming' || brief.trim().length < 10}>
          {busy === 'film' ? <Spinner /> : <Sparkles size={16} aria-hidden="true" />}
          {stage === 'filming' ? 'Filming…' : stage === 'ready' || failed ? 'Film it again' : 'Film it'}
        </button>
        <p className="mt-2 text-xs text-muted">
          The finished film is posted into this conversation, crediting everyone whose words went in. Depict living
          traditions with care: avoid sacred or restricted ceremonies and real people without consent.
        </p>
        {film.created_by === selfId && stage !== 'filming' && (
          <button
            type="button"
            className="btn-quiet -ml-2 mt-2 text-red-700 hover:text-red-800"
            disabled={!!busy}
            onClick={run('delete', async () => {
              if (!window.confirm(`Delete “${film.title}” for everyone in this room?`)) return;
              await deleteFilm(film.id);
              onBack();
            })}
          >
            <Trash2 size={14} aria-hidden="true" /> Delete this film
          </button>
        )}
      </section>
    </div>
  );
}

/** Room-level film making: a list of the room's films, or the workspace for one of them. */
export function FilmsPanel({ state, material, activeFilmId, onOpen, recentMessages, profileOf, selfId }) {
  const film = state.films.find((f) => f.id === activeFilmId);
  if (film) {
    return (
      <FilmWorkspace
        key={film.id}
        film={film}
        state={state}
        material={material}
        recentMessages={recentMessages}
        profileOf={profileOf}
        selfId={selfId}
        onBack={() => onOpen(null)}
      />
    );
  }
  return <FilmList state={state} onOpen={onOpen} profileOf={profileOf} />;
}
