"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, getQueues, postMessage, sentMessages, type MessageJob } from "@/lib/client";
import { appendPage, mergeFirstPage, unionById } from "@/lib/feed";
import { formatStamp } from "@/lib/format";
import { getGuest, setGuestName, useGuest, type Guest } from "@/lib/guest";
import { usePolling, useQueue } from "@/lib/hooks";
import { describeError, type QueueItem } from "@/lib/network";
import { useStore } from "@/lib/store";
import type { Message, MessagePage } from "@/lib/types";
import { MESSAGE_MAX_CHARS, cleanText } from "@/lib/validation";
import { IconRefresh, IconSend } from "./icons";
import { iconButton, primaryButton, textInput } from "./ui";

const LIMIT = 30;
/** Identical for every guest so the CDN serves polls from cache. */
const FEED_URL = `/api/messages?limit=${LIMIT}`;
const POLL_MS = 12_000;

export function ChatView() {
  const guest = useGuest();
  const queued = useQueue("messages") as readonly QueueItem<MessageJob>[];
  const sent = useStore(sentMessages);
  const [feed, setFeed] = useState<Message[]>([]);
  const feedRef = useRef<Message[]>([]);
  const [pinned, setPinned] = useState<Message[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  const apply = (items: Message[]) => {
    feedRef.current = items;
    setFeed(items);
  };

  const refresh = useCallback(async () => {
    const page = await getJson<MessagePage>(FEED_URL);
    const { items, reset } = mergeFirstPage(feedRef.current, page.items, page.nextCursor === null);
    apply(items);
    if (reset) setCursor(page.nextCursor);
    setPinned(page.pinned ?? []);
    setState("ready");
  }, []);

  useEffect(() => {
    refresh().catch(() => setState((s) => (s === "loading" ? "error" : s)));
  }, [refresh]);
  usePolling(refresh, POLL_MS, state !== "loading");

  const manualRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } catch {
      setState((s) => (s === "loading" ? "error" : s));
    } finally {
      setRefreshing(false);
    }
  };

  const loadOlder = async () => {
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const page = await getJson<MessagePage>(`${FEED_URL}&cursor=${encodeURIComponent(cursor)}`);
      apply(appendPage(feedRef.current, page.items));
      setCursor(page.nextCursor);
    } catch (err) {
      setOlderError(describeError(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  const messages = unionById(sent, feed);
  const pending = [...queued].reverse();

  return (
    <main className="px-4 pt-6">
      <div className="flex items-center justify-between">
        <h1 className="animate-fade-up font-display text-4xl">Wishes &amp; chat</h1>
        <button onClick={manualRefresh} disabled={refreshing} className={iconButton} aria-label="Refresh messages">
          <IconRefresh spinning={refreshing} />
        </button>
      </div>

      {pinned.length > 0 && (
        <section aria-label="Announcements" className="mt-4 space-y-2">
          {pinned.map((m) => (
            <article key={m.id} className="rounded-xl border border-gold bg-kasavu/40 p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-gold-deep">📌 {m.guest_name}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.content}</p>
            </article>
          ))}
        </section>
      )}

      <Composer guest={guest} />

      <ul className="mt-4 space-y-2" aria-live="polite">
        {pending.map((item) => (
          <PendingRow key={item.id} item={item} />
        ))}
        {messages.map((m) => (
          <li key={m.id} className="animate-fade-up rounded-2xl bg-white/85 p-3.5 shadow-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[15px] font-semibold">
                {m.guest_name}
                {m.is_official && <span className="ml-1.5 rounded-full bg-gold-deep px-1.5 py-0.5 align-middle text-[10px] font-medium text-ivory">Couple</span>}
              </span>
              <time className="shrink-0 text-[11px] text-muted" dateTime={m.created_at}>{formatStamp(m.created_at)}</time>
            </div>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px]">{m.content}</p>
          </li>
        ))}
      </ul>

      {state === "loading" && <p className="mt-6 text-center text-sm text-muted">Loading messages…</p>}
      {state === "error" && (
        <p className="mt-6 text-center text-sm text-muted">
          Couldn&apos;t load messages. <button className="underline" onClick={manualRefresh}>Try again</button>
        </p>
      )}
      {state === "ready" && messages.length === 0 && pending.length === 0 && (
        <p className="mt-6 text-center text-sm text-muted">Be the first to send your wishes!</p>
      )}
      {cursor && (
        <div className="my-4 text-center">
          <button onClick={loadOlder} disabled={loadingOlder} className="min-h-12 rounded-full border border-kasavu px-5 text-[15px] text-gold-deep transition-transform active:scale-95">
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
          {olderError && <p className="mt-1 text-xs text-red-700">{olderError}</p>}
        </div>
      )}
    </main>
  );
}

function PendingRow({ item }: { item: QueueItem<MessageJob> }) {
  const { messages } = getQueues();
  return (
    <li className={`rounded-xl border border-dashed p-3 ${item.dead ? "border-red-300 bg-red-50" : "border-kasavu bg-white/60"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-sm font-semibold">{item.payload.guest_name}</span>
        <span className="shrink-0 text-[11px] text-muted">
          {item.dead ? "Not sent" : item.attempts > 0 ? "Waiting for signal…" : "Sending…"}
        </span>
      </div>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm opacity-70">{item.payload.content}</p>
      {item.dead && (
        <div className="mt-2 flex items-center gap-3 text-xs">
          <span className="flex-1 text-red-700">{item.lastError}</span>
          <button className="font-semibold text-gold-deep underline" onClick={() => { messages.retry(item.id); void messages.flush(); }}>Retry</button>
          <button className="text-muted underline" onClick={() => messages.remove(item.id)}>Delete</button>
        </div>
      )}
    </li>
  );
}

function Composer({ guest }: { guest: Guest }) {
  const [text, setText] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const needsName = guest.source === "default" || editingName;
  const clean = cleanText(text);
  const length = [...clean].length;
  const tooLong = length > MESSAGE_MAX_CHARS;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!clean || tooLong) return;
    if (needsName) {
      // Editing with an empty box keeps the current name; a first-time guest must type one.
      const next = editingName && !name.trim() ? guest.name : name;
      if (!setGuestName(next)) return setError("Please enter your name");
      setEditingName(false);
    }
    postMessage(getGuest(), clean);
    setText("");
  };

  return (
    <form onSubmit={submit} className="mt-4 animate-fade-up rounded-3xl border border-kasavu bg-white/85 p-4 shadow-sm [animation-delay:100ms]">
      {needsName ? (
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          maxLength={60}
          autoComplete="name"
          className={`mb-2 ${textInput}`}
        />
      ) : (
        <p className="mb-2 text-sm text-muted">
          Posting as <span className="font-semibold text-ink">{guest.name}</span> ·{" "}
          <button type="button" className="underline underline-offset-4" onClick={() => { setName(guest.name); setEditingName(true); }}>change</button>
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder="Send your blessings to the couple…"
        className={`resize-none ${textInput}`}
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className={`text-xs ${tooLong ? "text-red-700" : "text-muted"}`}>
          {error ?? (length > MESSAGE_MAX_CHARS * 0.8 ? `${length}/${MESSAGE_MAX_CHARS}` : "")}
        </span>
        <button type="submit" disabled={!clean || tooLong} className={primaryButton}>
          <IconSend /> Send
        </button>
      </div>
    </form>
  );
}
