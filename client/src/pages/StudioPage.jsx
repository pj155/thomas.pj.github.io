import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Ban, Check, Clapperboard, Film, ImagePlus, Send, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useGenerations } from '../hooks/useGenerations';
import { ROOMS } from '../lib/rooms';
import { safeMediaUrl, sendMessage, videoCard } from '../lib/messages';
import { friendlyError } from '../lib/supabase';
import { MotifBand } from '../components/Motif';
import { ErrorNote, Spinner, timeLabel } from '../components/ui';

const STYLE_TAGS = ['Golden hour', 'Documentary', '35mm film', 'Tracking shot', 'Slow push-in', 'Aerial sweep', 'Handheld', 'Slow motion', 'Candlelit', 'Misty dawn'];
const IDEAS = [
  'A lantern festival on a wide river at dusk, families releasing paper lights from wooden boats',
  'Weavers at backstrap looms in a highland village, bright wool drying on stone walls',
  'A tea ceremony in a quiet garden pavilion, steam rising in morning light',
  'Dancers in embroidered dress circling a bonfire at a midsummer celebration',
];
const STATUS = {
  queued: { label: 'In the queue', tone: 'text-muted' },
  in_progress: { label: 'Filming…', tone: 'text-accent' },
  completed: { label: 'Ready', tone: 'text-accent' },
  failed: { label: 'Failed', tone: 'text-red-700' },
  nsfw: { label: 'Blocked by moderation', tone: 'text-red-700' },
  canceled: { label: 'Canceled', tone: 'text-muted' },
};
const isActive = (g) => g.status === 'queued' || g.status === 'in_progress';

function GenerationCard({ gen, onCancel, onDelete, onShare }) {
  const [room, setRoom] = useState(ROOMS[0].id);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [error, setError] = useState(null);
  const src = gen.status === 'completed' ? safeMediaUrl(gen.video_url) : null;
  const status = STATUS[gen.status] || STATUS.queued;

  const run = (name, fn, done) => async () => {
    setBusy(name);
    setError(null);
    setNote(null);
    try {
      await fn();
      if (done) setNote(done);
    } catch (err) {
      setError(err.status ? err.message : friendlyError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <motion.li layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} className="card overflow-hidden">
      <div className="relative aspect-video bg-ink/90">
        {src ? (
          <video src={src} controls playsInline preload="metadata" className="h-full w-full" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-white/80">
            {isActive(gen) ? (
              <>
                <Spinner size={22} />
                <span>{status.label}</span>
                <span className="text-xs text-white/60">This usually takes a few minutes. You can leave this page.</span>
              </>
            ) : (
              <>
                <Ban size={22} aria-hidden="true" />
                <span>{gen.error || status.label}</span>
              </>
            )}
          </div>
        )}
      </div>
      <div className="space-y-2 p-3">
        <p className="line-clamp-3 text-sm">{gen.prompt}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          <span role="status" className={`font-medium ${status.tone}`}>{status.label}</span>
          <span>· {gen.duration}s · {gen.aspect_ratio}</span>
          <time dateTime={gen.created_at}>· {timeLabel(gen.created_at)}</time>
        </p>
        {gen.style_tags?.length > 0 && (
          <p className="flex flex-wrap gap-1">
            {gen.style_tags.map((t) => (
              <span key={t} className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] text-accent">{t}</span>
            ))}
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {src && (
            <>
              <label className="sr-only" htmlFor={`room-${gen.id}`}>Room to share in</label>
              <select id={`room-${gen.id}`} className="field w-auto flex-1 py-1.5" value={room} onChange={(e) => setRoom(e.target.value)}>
                {ROOMS.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <button type="button" className="btn-primary py-1.5" disabled={!!busy} onClick={run('share', () => onShare(gen, room), 'Shared')}>
                {busy === 'share' ? <Spinner /> : note ? <Check size={15} aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
                {note || 'Share'}
              </button>
            </>
          )}
          {isActive(gen) ? (
            <button type="button" className="btn-ghost py-1.5" disabled={!!busy} onClick={run('cancel', () => onCancel(gen.id))}>
              {busy === 'cancel' && <Spinner />} Cancel
            </button>
          ) : (
            <button type="button" className="btn-quiet ml-auto" disabled={!!busy} onClick={run('delete', () => onDelete(gen.id))} aria-label="Remove from journal">
              {busy === 'delete' ? <Spinner /> : <Trash2 size={15} aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </motion.li>
  );
}

export default function StudioPage() {
  const { user } = useAuth();
  const { generations, loading, error, pollWarning, create, cancel, remove } = useGenerations();
  const [prompt, setPrompt] = useState('');
  const [tags, setTags] = useState([]);
  const [duration, setDuration] = useState(5);
  const [aspect, setAspect] = useState('16:9');
  const [imageUrl, setImageUrl] = useState('');
  const [showImage, setShowImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  const toggleTag = (t) => setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : prev.length < 6 ? [...prev, t] : prev));

  async function submit(e) {
    e.preventDefault();
    const text = prompt.trim();
    if (text.length < 3) {
      setFormError('Describe the scene you would like to see.');
      return;
    }
    const image = showImage ? imageUrl.trim() : '';
    if (image && !/^https:\/\//i.test(image)) {
      setFormError('The reference image must be a public https:// link.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await create({ prompt: text, style_tags: tags, duration, aspect_ratio: aspect, ...(image ? { image_url: image } : {}) });
      setPrompt('');
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const share = (gen, roomId) => sendMessage({ roomId, senderId: user.id, card: videoCard(gen) });

  return (
    <div className="mx-auto grid max-w-7xl gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <section aria-labelledby="studio-title" className="card h-fit overflow-hidden lg:sticky lg:top-4">
        <MotifBand />
        <form onSubmit={submit} className="space-y-4 p-5">
          <div>
            <h1 id="studio-title" className="flex items-center gap-2 text-3xl">
              <Clapperboard size={24} className="text-accent" aria-hidden="true" /> Studio
            </h1>
            <p className="mt-1 text-sm text-muted">
              Your solo sketchbook: describe a festival, ceremony, landscape or craft and film it on your own.
            </p>
            <p className="mt-2 rounded-lg bg-accent/10 px-3 py-2 text-sm">
              Making something with others? Open a room in <strong>Exchange</strong> and start a film from the
              conversation.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="prompt">Scene</label>
            <textarea
              id="prompt"
              className="field"
              rows={5}
              maxLength={1000}
              placeholder="Who is there, what are they wearing and doing, where and when?"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <p className="mt-1 text-right text-xs text-muted">{prompt.length}/1000</p>
            <div className="flex flex-wrap gap-1.5">
              {IDEAS.map((idea, i) => (
                <button key={idea} type="button" className="chip" onClick={() => setPrompt(idea)}>
                  <Sparkles size={12} aria-hidden="true" /> Idea {i + 1}
                </button>
              ))}
            </div>
          </div>
          <fieldset>
            <legend className="label">Style <span className="normal-case">(up to 6)</span></legend>
            <div className="flex flex-wrap gap-1.5">
              {STYLE_TAGS.map((t) => (
                <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)} className={`chip ${tags.includes(t) ? 'chip-on' : ''}`}>
                  {t}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="duration">Length</label>
              <select id="duration" className="field" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                <option value={5}>5 seconds</option>
                <option value={10}>10 seconds</option>
                <option value={15}>15 seconds</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="aspect">Frame</label>
              <select id="aspect" className="field" value={aspect} onChange={(e) => setAspect(e.target.value)}>
                <option value="16:9">Wide 16:9</option>
                <option value="9:16">Tall 9:16</option>
                <option value="1:1">Square 1:1</option>
              </select>
            </div>
          </div>
          <div>
            <button type="button" className="btn-quiet -ml-2" aria-expanded={showImage} onClick={() => setShowImage((v) => !v)}>
              <ImagePlus size={15} aria-hidden="true" /> {showImage ? 'Remove reference image' : 'Animate a reference image instead'}
            </button>
            {showImage && (
              <div className="mt-2">
                <label className="label" htmlFor="image-url">Image link</label>
                <input id="image-url" type="url" className="field" placeholder="https://…" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
              </div>
            )}
          </div>
          <ErrorNote>{formError}</ErrorNote>
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? <Spinner /> : <Film size={16} aria-hidden="true" />}
            {busy ? 'Sending to Higgsfield…' : 'Generate video'}
          </button>
          <p className="text-xs text-muted">
            Depict living traditions with care: avoid sacred or restricted ceremonies and real people without consent.
          </p>
        </form>
      </section>

      <section aria-labelledby="journal-title">
        <h2 id="journal-title" className="text-2xl">Cultural journal</h2>
        <p className="mb-4 text-sm text-muted">Every film you make is kept here. Share the good ones into a room.</p>
        <ErrorNote className="mb-3">{error}</ErrorNote>
        {pollWarning && <p role="status" className="mb-3 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-muted">{pollWarning}</p>}
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> Opening your journal…</p>
        ) : generations.length === 0 && !error ? (
          <div className="card flex flex-col items-center gap-2 p-10 text-center">
            <Film size={28} className="text-accent" aria-hidden="true" />
            <p className="font-display text-xl">Your journal is empty</p>
            <p className="max-w-xs text-sm text-muted">Describe a scene on the left — or start from one of the ideas — to make your first film.</p>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            <AnimatePresence initial={false}>
              {generations.map((g) => (
                <GenerationCard key={g.id} gen={g} onCancel={cancel} onDelete={remove} onShare={share} />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </div>
  );
}
