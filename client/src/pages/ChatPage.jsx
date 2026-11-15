import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Clapperboard, Film, Lightbulb, Menu, ScrollText, Send, Shuffle, Trash2, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDirectory, useProfiles } from '../hooks/useProfiles';
import { useRoomMessages } from '../hooks/useRoomMessages';
import { useFilmContributions, useRoomFilms } from '../hooks/useFilms';
import { FilmsPanel } from '../components/FilmsPanel';
import { PROMPTS, ROOMS, dmPartnerId, dmRoomId, isDm } from '../lib/rooms';
import { friendlyError } from '../lib/supabase';
import { Badge } from '../components/Motif';
import { CardComposer } from '../components/CardComposer';
import { KnowledgeCard } from '../components/KnowledgeCard';
import { Modal } from '../components/Modal';
import { VideoPicker } from '../components/VideoPicker';
import { ErrorNote, Spinner, timeLabel } from '../components/ui';

function RoomList({ roomId, onSelect, people, loadingPeople, onEncounter, selfId }) {
  return (
    <nav aria-label="Conversations" className="space-y-5">
      <div>
        <p className="label px-2">Rooms</p>
        <ul className="space-y-0.5">
          {ROOMS.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                aria-current={roomId === r.id ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                  roomId === r.id ? 'bg-accent text-white' : 'hover:bg-ink/5'
                }`}
              >
                <r.icon size={16} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="label px-2">People</p>
        <button type="button" className="btn-ghost mb-2 w-full" onClick={onEncounter} disabled={!people.length}>
          <Shuffle size={15} aria-hidden="true" /> Meet someone new
        </button>
        {loadingPeople && <p className="px-2 text-xs text-muted">Loading…</p>}
        {!loadingPeople && !people.length && (
          <p className="px-2 text-xs text-muted">No one else has arrived yet. Invite a friend!</p>
        )}
        <ul className="space-y-0.5">
          {people.map((p) => {
            const id = dmRoomId(selfId, p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  aria-current={roomId === id ? 'page' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${
                    roomId === id ? 'bg-accent/15 font-medium' : 'hover:bg-ink/5'
                  }`}
                >
                  <Badge motifId={p.cultural_badge} size={26} />
                  <span className="min-w-0">
                    <span className="block truncate">{p.username}</span>
                    {p.heritage && <span className="block truncate text-xs text-muted">{p.heritage}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

function Message({ message, sender, own, onDelete, onAddToFilm, inFilm, filmTitle }) {
  const canAdd = message.card_data?.type !== 'video';
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="group flex gap-3"
    >
      <Badge motifId={sender?.cultural_badge} size={34} title={sender?.heritage || undefined} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="truncate font-semibold">{sender?.username || 'Traveller'}</span>
          {own && <span className="text-xs text-accent">you</span>}
          <time dateTime={message.created_at} className="shrink-0 text-xs text-muted">
            {timeLabel(message.created_at)}
          </time>
          <span className="ml-auto flex shrink-0 items-center">
            {canAdd &&
              (inFilm ? (
                <span className="flex items-center gap-0.5 rounded p-1 text-xs text-accent" title={`In “${filmTitle}”`}>
                  <Check size={13} aria-hidden="true" /> <span className="sr-only">Already in the film</span>
                  <Film size={13} aria-hidden="true" />
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddToFilm(message.id)}
                  aria-label={filmTitle ? `Add to the film “${filmTitle}”` : 'Add to a film'}
                  title={filmTitle ? `Add to “${filmTitle}”` : 'Add to a film'}
                  className="rounded p-1 text-muted hover:text-accent focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Film size={14} aria-hidden="true" />
                </button>
              ))}
            {own && (
              <button
                type="button"
                onClick={() => onDelete(message.id)}
                aria-label="Delete message"
                className="rounded p-1 text-muted hover:text-red-700 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </span>
        </p>
        {message.content && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.content}</p>}
        {message.card_data && (
          <div className="mt-2">
            <KnowledgeCard card={message.card_data} motifId={sender?.cultural_badge} />
          </div>
        )}
      </div>
    </motion.li>
  );
}

function KnowledgeTimeline({ cards, profileOf }) {
  if (!cards.length) {
    return (
      <p className="text-sm text-muted">
        Nothing kept here yet. Share a recipe, idiom, custom or story as a card and it stays here — out of the scroll.
      </p>
    );
  }
  return (
    <ol className="space-y-4">
      {cards.map((m) => {
        const sender = profileOf(m.sender_id);
        return (
          <li key={m.id}>
            <p className="mb-1 flex items-center gap-1.5 text-xs text-muted">
              <Badge motifId={sender?.cultural_badge} size={18} />
              {sender?.username || 'Traveller'} · {timeLabel(m.created_at)}
            </p>
            <KnowledgeCard card={m.card_data} motifId={sender?.cultural_badge} compact />
          </li>
        );
      })}
    </ol>
  );
}

export default function ChatPage({ onOpenStudio }) {
  const { user, profile } = useAuth();
  const [roomId, setRoomId] = useState(ROOMS[0].id);
  const { messages, loading, error, live, send, remove } = useRoomMessages(roomId, user.id);
  const { people, loading: loadingPeople } = useDirectory(user.id);

  const filmsState = useRoomFilms(roomId, user.id);
  const [activeFilmId, setActiveFilmId] = useState(null);
  const material = useFilmContributions(activeFilmId, user.id);
  const [panel, setPanel] = useState('films'); // 'films' | 'kept'
  const activeFilm = filmsState.films.find((f) => f.id === activeFilmId) || null;
  const inFilm = useMemo(() => new Set(material.contributions.map((c) => c.source_message_id).filter(Boolean)), [material.contributions]);

  const senderIds = useMemo(
    () => [
      ...new Set([
        ...messages.map((m) => m.sender_id),
        ...filmsState.films.flatMap((f) => [f.created_by, f.brief_updated_by]),
        ...material.contributions.flatMap((c) => [c.author_id, c.source?.sender_id]),
      ].filter(Boolean)),
    ],
    [messages, filmsState.films, material.contributions],
  );
  const partnerId = isDm(roomId) ? dmPartnerId(roomId, user.id) : null;
  const profileOf = useProfiles(partnerId ? [...senderIds, partnerId] : senderIds);
  const lookup = (id) => (id === user.id ? profile : profileOf(id));

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [showPrompts, setShowPrompts] = useState(false);
  const [dialog, setDialog] = useState(null); // 'card' | 'video' | 'rooms' | 'cards'

  const room = ROOMS.find((r) => r.id === roomId);
  const partner = partnerId ? lookup(partnerId) : null;
  const title = room ? room.name : partner?.username || 'Direct message';
  const subtitle = room ? room.blurb : partner?.heritage || 'A private conversation between the two of you.';
  const cards = useMemo(() => messages.filter((m) => m.card_data).reverse(), [messages]);

  // Stay pinned to the newest message unless the reader has scrolled up.
  const listRef = useRef(null);
  const pinned = useRef(true);
  useEffect(() => {
    pinned.current = true;
  }, [roomId]);
  useEffect(() => {
    const el = listRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);
  const onScroll = (e) => {
    const el = e.currentTarget;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const inputRef = useRef(null);
  const selectRoom = (id) => {
    setRoomId(id);
    setActiveFilmId(null);
    setDialog(null);
    setSendError(null);
  };

  function encounter() {
    const different = people.filter((p) => p.cultural_badge !== profile.cultural_badge);
    const pool = different.length ? different : people;
    if (!pool.length) return;
    const match = pool[Math.floor(Math.random() * pool.length)];
    selectRoom(dmRoomId(user.id, match.id));
    setDraft(PROMPTS[Math.floor(Math.random() * PROMPTS.length)]);
    inputRef.current?.focus();
  }

  async function submit(e) {
    e?.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setSendError(null);
    try {
      pinned.current = true;
      await send({ content });
      setDraft('');
    } catch (err) {
      setSendError(friendlyError(err, 'Message not sent. Try again.'));
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  const shareCard = async (card) => {
    pinned.current = true;
    await send({ card });
  };

  const isWide = () => window.matchMedia('(min-width: 1024px)').matches;
  const showFilms = () => {
    setPanel('films');
    if (!isWide()) setDialog('films');
  };

  // Pull one message into the film being worked on; with none open, go and pick one.
  async function addToFilm(messageId) {
    if (!activeFilm) {
      setSendError(null);
      showFilms();
      return;
    }
    try {
      await material.addMessages([messageId]);
    } catch (err) {
      setSendError(friendlyError(err, 'Could not add that to the film.'));
    }
  }

  async function deleteMessage(id) {
    try {
      await remove(id);
    } catch (err) {
      setSendError(friendlyError(err, 'Could not delete the message.'));
    }
  }

  const roomList = (
    <RoomList
      roomId={roomId}
      onSelect={selectRoom}
      people={people}
      loadingPeople={loadingPeople}
      onEncounter={encounter}
      selfId={user.id}
    />
  );

  const filmsPanel = (
    <FilmsPanel
      state={filmsState}
      material={material}
      activeFilmId={activeFilmId}
      onOpen={setActiveFilmId}
      recentMessages={messages}
      profileOf={lookup}
      selfId={user.id}
    />
  );

  return (
    <div className="mx-auto grid h-full max-w-[1500px] grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)_380px]">
      <aside className="scroll-thin hidden overflow-y-auto border-r border-line bg-surface/70 p-3 md:block">{roomList}</aside>

      <section className="flex min-h-0 flex-col" aria-label={title}>
        <header className="flex items-center gap-3 border-b border-line bg-surface/80 px-4 py-2.5 backdrop-blur">
          <button type="button" className="btn-quiet md:hidden" onClick={() => setDialog('rooms')} aria-label="Rooms and people">
            <Menu size={18} aria-hidden="true" />
          </button>
          {partner && <Badge motifId={partner.cultural_badge} size={34} />}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl leading-tight">{title}</h2>
            <p className="truncate text-xs text-muted">{subtitle}</p>
          </div>
          <span
            className={`hidden items-center gap-1 text-xs sm:flex ${live ? 'text-accent' : 'text-muted'}`}
            title={live ? 'Messages arrive instantly' : 'Reconnecting…'}
          >
            {live ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
            {live ? 'Live' : 'Connecting'}
          </span>
          <button type="button" className="btn-primary px-3 lg:hidden" onClick={() => setDialog('films')}>
            <Clapperboard size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Films</span> {filmsState.films.length || ''}
          </button>
          <button type="button" className="btn-ghost px-3 lg:hidden" onClick={() => setDialog('cards')}>
            <ScrollText size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Kept</span> {cards.length || ''}
          </button>
        </header>

        <div ref={listRef} onScroll={onScroll} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <ErrorNote className="mb-3">{error}</ErrorNote>
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> Loading conversation…</p>
          ) : messages.length === 0 && !error ? (
            <div className="mx-auto mt-10 max-w-sm text-center">
              <h3 className="text-2xl">The floor is yours</h3>
              <p className="mt-1 text-sm text-muted">Open with a question — curiosity is the best greeting.</p>
              <div className="mt-4 flex flex-col gap-2">
                {PROMPTS.slice(0, 3).map((p) => (
                  <button key={p} type="button" className="chip justify-center py-2" onClick={() => { setDraft(p); inputRef.current?.focus(); }}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="space-y-4">
              {messages.map((m) => (
                <Message
                  key={m.id}
                  message={m}
                  sender={lookup(m.sender_id)}
                  own={m.sender_id === user.id}
                  onDelete={deleteMessage}
                  onAddToFilm={addToFilm}
                  inFilm={inFilm.has(m.id)}
                  filmTitle={activeFilm?.title}
                />
              ))}
            </ul>
          )}
        </div>

        <footer className="border-t border-line bg-surface/90 p-3">
          <ErrorNote className="mb-2">{sendError}</ErrorNote>
          <AnimatePresence initial={false}>
            {showPrompts && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="scroll-thin mb-2 flex gap-2 overflow-x-auto pb-1">
                  {PROMPTS.map((p) => (
                    <button key={p} type="button" className="chip shrink-0" onClick={() => { setDraft(p); setShowPrompts(false); inputRef.current?.focus(); }}>
                      {p}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <form onSubmit={submit} className="flex items-end gap-2">
            <div className="flex shrink-0 gap-0.5">
              <button type="button" className="btn-quiet" onClick={() => setShowPrompts((v) => !v)} aria-pressed={showPrompts} aria-label="Conversation starters" title="Conversation starters">
                <Lightbulb size={18} aria-hidden="true" />
              </button>
              <button type="button" className="btn-quiet" onClick={() => setDialog('card')} aria-label="Share a knowledge card" title="Share a knowledge card">
                <ScrollText size={18} aria-hidden="true" />
              </button>
              <button type="button" className="btn-quiet" onClick={() => setDialog('video')} aria-label="Share a video" title="Share a video from your journal">
                <Clapperboard size={18} aria-hidden="true" />
              </button>
            </div>
            <label htmlFor="composer" className="sr-only">Message</label>
            <textarea
              id="composer"
              ref={inputRef}
              rows={1}
              maxLength={4000}
              className="field max-h-32 min-h-[40px] flex-1 resize-none"
              placeholder="Write a message"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
              }}
            />
            <button type="submit" className="btn-primary h-10" disabled={!draft.trim() || sending} aria-label="Send message">
              {sending ? <Spinner /> : <Send size={16} aria-hidden="true" />}
            </button>
          </form>
        </footer>
      </section>

      <aside className="hidden min-h-0 flex-col border-l border-line bg-surface/70 lg:flex" aria-label="Films and kept knowledge">
        <div role="tablist" aria-label="Room panel" className="flex shrink-0 border-b border-line">
          {[
            { id: 'films', label: 'Films', icon: Clapperboard, count: filmsState.films.length },
            { id: 'kept', label: 'Kept', icon: ScrollText, count: cards.length },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={panel === t.id}
              onClick={() => setPanel(t.id)}
              className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                panel === t.id ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              <t.icon size={15} aria-hidden="true" /> {t.label}
              {t.count > 0 && <span className="rounded-full bg-ink/5 px-1.5 text-xs">{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
          {panel === 'films' ? (
            filmsPanel
          ) : (
            <>
              <p className="mb-4 text-xs text-muted">Cards and films shared here, newest first.</p>
              <KnowledgeTimeline cards={cards} profileOf={lookup} />
            </>
          )}
        </div>
      </aside>

      <AnimatePresence>
        {dialog === 'card' && <CardComposer key="card" onClose={() => setDialog(null)} onSubmit={shareCard} defaultOrigin={profile.heritage || ''} />}
        {dialog === 'video' && <VideoPicker key="video" onClose={() => setDialog(null)} onSubmit={shareCard} onOpenStudio={onOpenStudio} />}
        {dialog === 'rooms' && (
          <Modal key="rooms" title="Conversations" onClose={() => setDialog(null)}>{roomList}</Modal>
        )}
        {dialog === 'films' && (
          <Modal key="films" title="Films" onClose={() => setDialog(null)}>{filmsPanel}</Modal>
        )}
        {dialog === 'cards' && (
          <Modal key="cards" title="Kept in this room" onClose={() => setDialog(null)}>
            <KnowledgeTimeline cards={cards} profileOf={lookup} />
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}
