"use client";
import { useCallback, useEffect, useState } from "react";
import { coupleTitle, getEvent, sanitizeGuestName, shareLink } from "@/config/wedding.config";
import { formatStamp, shortTitle } from "@/lib/format";
import { HttpError, describeError, fetchJson, randomId } from "@/lib/network";
import type { AdminMessage, AdminPhoto, Page } from "@/lib/types";

type Tab = "messages" | "photos" | "links" | "export" | "setup";

/** Admin calls: GETs retry; PATCH flag updates are idempotent, so they may retry too. */
function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  return fetchJson<T>(
    url,
    { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" },
    { timeoutMs: 12_000, retries: 2, retryNonIdempotent: method === "PATCH" },
  );
}

export function AdminView() {
  const [auth, setAuth] = useState<"checking" | "login" | "ready" | "disabled">("checking");
  const [tab, setTab] = useState<Tab>("messages");

  const check = useCallback(() => {
    api<{ admin: boolean; configured: boolean }>("/api/admin/session").then(
      (s) => setAuth(s.admin ? "ready" : s.configured ? "login" : "disabled"),
      () => setAuth("login"),
    );
  }, []);
  useEffect(check, [check]);

  /** Any 401 from a child sends us back to the PIN screen. */
  const onError = useCallback((err: unknown) => {
    if (err instanceof HttpError && err.status === 401) setAuth("login");
    return describeError(err);
  }, []);

  if (auth === "checking") return <p className="p-6 text-center text-sm text-muted">Checking…</p>;
  if (auth === "disabled") return <p className="p-6 text-center text-sm">Admin is disabled: set <code>ADMIN_PIN</code> (4+ characters) on the server.</p>;
  if (auth === "login") return <Login onDone={() => setAuth("ready")} />;

  const tabs: [Tab, string][] = [["messages", "Messages"], ["photos", "Photos"], ["links", "Share links"], ["export", "Export"], ["setup", "Setup"]];
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl">Admin</h1>
        <button className="text-sm text-muted underline" onClick={() => void api("/api/admin/session", "DELETE").finally(() => setAuth("login"))}>Log out</button>
      </div>
      <nav className="mt-4 flex gap-2 overflow-x-auto">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${tab === id ? "border-gold-deep bg-gold-deep text-ivory" : "border-kasavu bg-white"}`}>{label}</button>
        ))}
      </nav>
      <div className="mt-4">
        {tab === "messages" && <Messages onError={onError} />}
        {tab === "photos" && <Photos onError={onError} />}
        {tab === "links" && <ShareLinks />}
        {tab === "export" && <Export />}
        {tab === "setup" && <Setup onError={onError} />}
      </div>
      <p className="mt-6 text-xs text-muted">Changes reach guests within about 40 seconds (edge cache).</p>
    </main>
  );
}

function Login({ onDone }: { onDone(): void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) }, { retries: 0 });
      onDone();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mx-auto mt-24 max-w-xs space-y-3 px-4 text-center">
      <h1 className="font-display text-3xl">Admin</h1>
      <input type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN" aria-label="Admin PIN" className="w-full rounded-lg border border-kasavu bg-white px-3 py-2 text-center tracking-widest" />
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button disabled={busy || !pin} className="w-full rounded-full bg-gold-deep py-2 text-ivory disabled:opacity-40">{busy ? "Checking…" : "Enter"}</button>
    </form>
  );
}

function usePaged<T extends { id: string }>(url: string, onError: (e: unknown) => string) {
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    async (from: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const page = await api<Page<T>>(from ? `${url}${url.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(from)}` : url);
        setItems((prev) => (from ? [...prev, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (err) {
        setError(onError(err));
      } finally {
        setLoading(false);
      }
    },
    [url, onError],
  );
  useEffect(() => void load(null), [load]);
  const replace = (item: T) => setItems((prev) => prev.map((p) => (p.id === item.id ? item : p)));
  return { items, cursor, error, loading, load, replace, setError };
}

function Messages({ onError }: { onError(e: unknown): string }) {
  const { items, cursor, error, loading, load, replace, setError } = usePaged<AdminMessage>("/api/admin/messages?limit=50", onError);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);

  const patch = async (m: AdminMessage, flags: Partial<Pick<AdminMessage, "is_pinned" | "is_hidden">>) => {
    try {
      replace((await api<{ message: AdminMessage }>("/api/admin/messages", "PATCH", { id: m.id, ...flags })).message);
    } catch (err) {
      setError(onError(err));
    }
  };
  const announce = async (e: React.FormEvent) => {
    e.preventDefault();
    setPosting(true);
    try {
      await api("/api/admin/messages", "POST", { client_id: randomId(), content: text });
      setText("");
      await load(null);
    } catch (err) {
      setError(onError(err));
    } finally {
      setPosting(false);
    }
  };

  return (
    <section>
      <form onSubmit={announce} className="rounded-xl border border-gold bg-kasavu/30 p-3">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={`Pinned announcement from ${coupleTitle()}…`} className="w-full rounded-lg border border-kasavu bg-white px-3 py-2 text-sm" />
        <button disabled={posting || !text.trim()} className="mt-2 rounded-full bg-gold-deep px-4 py-1.5 text-sm text-ivory disabled:opacity-40">Post announcement</button>
      </form>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <ul className="mt-3 divide-y divide-kasavu rounded-xl bg-white">
        {items.map((m) => (
          <li key={m.id} className={`p-3 ${m.is_hidden ? "opacity-50" : ""}`}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">{m.guest_name} {m.is_pinned && <span className="text-gold-deep">📌</span>} {m.is_hidden && <span className="text-xs text-red-700">hidden</span>}</span>
              <time className="text-xs text-muted">{formatStamp(m.created_at)}</time>
            </div>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{m.content}</p>
            <div className="mt-1 flex gap-3 text-xs">
              <button className="text-gold-deep underline" onClick={() => void patch(m, { is_pinned: !m.is_pinned })}>{m.is_pinned ? "Unpin" : "Pin"}</button>
              <button className="text-red-700 underline" onClick={() => void patch(m, { is_hidden: !m.is_hidden })}>{m.is_hidden ? "Restore" : "Hide"}</button>
            </div>
          </li>
        ))}
      </ul>
      {cursor && <button disabled={loading} onClick={() => void load(cursor)} className="mt-3 text-sm text-gold-deep underline">{loading ? "Loading…" : "Load more"}</button>}
    </section>
  );
}

function Photos({ onError }: { onError(e: unknown): string }) {
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const { items, cursor, error, loading, load, replace, setError } = usePaged<AdminPhoto>(`/api/admin/photos?limit=48${hiddenOnly ? "&hidden=1" : ""}`, onError);
  const toggle = async (p: AdminPhoto) => {
    try {
      replace((await api<{ photo: AdminPhoto }>("/api/admin/photos", "PATCH", { id: p.id, is_hidden: !p.is_hidden })).photo);
    } catch (err) {
      setError(onError(err));
    }
  };
  return (
    <section>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hiddenOnly} onChange={(e) => setHiddenOnly(e.target.checked)} /> Hidden only</label>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {items.map((p) => {
          const ev = p.event_id ? getEvent(p.event_id) : undefined;
          return (
            <li key={p.id} className="relative">
              <a href={p.original_url} target="_blank" rel="noopener noreferrer">
                <img src={p.thumb_url} alt="" loading="lazy" className={`aspect-square w-full rounded object-cover ${p.is_hidden ? "opacity-30 grayscale" : ""}`} />
              </a>
              <p className="mt-0.5 truncate text-[11px] text-muted">{p.guest_name}{ev ? ` · ${shortTitle(ev)}` : ""}</p>
              <button onClick={() => void toggle(p)} className={`absolute right-1 top-1 rounded-full px-2 py-0.5 text-[11px] ${p.is_hidden ? "bg-white text-ink" : "bg-red-700 text-white"}`}>
                {p.is_hidden ? "Restore" : "Hide"}
              </button>
            </li>
          );
        })}
      </ul>
      {!loading && items.length === 0 && <p className="mt-3 text-sm text-muted">No photos.</p>}
      {cursor && <button disabled={loading} onClick={() => void load(cursor)} className="mt-3 text-sm text-gold-deep underline">{loading ? "Loading…" : "Load more"}</button>}
    </section>
  );
}

function ShareLinks() {
  const [names, setNames] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const rows = [...new Set(names.split("\n").map((n) => sanitizeGuestName(n)).filter((n): n is string => !!n))].map((name) => ({ name, link: shareLink(origin, name) }));
  const whatsapp = (r: { name: string; link: string }) =>
    `https://wa.me/?text=${encodeURIComponent(`Dear ${r.name}, ${coupleTitle()} warmly invite you to our wedding. Schedule, directions & photos: ${r.link}`)}`;
  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied(null);
    }
  };
  const csv = "name,link\r\n" + rows.map((r) => `"${r.name.replace(/"/g, '""')}","${r.link}"`).join("\r\n");

  return (
    <section>
      <textarea value={names} onChange={(e) => setNames(e.target.value)} rows={6} placeholder={"One guest or family per line\nThomas Family\nAmmachi & Appachan"} className="w-full rounded-lg border border-kasavu bg-white px-3 py-2 text-sm" />
      {rows.length > 0 && (
        <>
          <div className="mt-2 flex gap-3 text-sm">
            <button className="text-gold-deep underline" onClick={() => void copy(rows.map((r) => `${r.name}: ${r.link}`).join("\n"), "all")}>{copied === "all" ? "Copied!" : "Copy all"}</button>
            <a className="text-gold-deep underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`} download="share-links.csv">Download CSV</a>
          </div>
          <ul className="mt-2 divide-y divide-kasavu rounded-xl bg-white text-sm">
            {rows.map((r) => (
              <li key={r.name} className="flex items-center gap-2 p-2">
                <span className="w-1/3 truncate font-medium">{r.name}</span>
                <code className="flex-1 truncate text-xs text-muted">{r.link}</code>
                <button className="text-xs text-gold-deep underline" onClick={() => void copy(r.link, r.name)}>{copied === r.name ? "Copied" : "Copy"}</button>
                <a className="text-xs text-gold-deep underline" href={whatsapp(r)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Export() {
  return (
    <section className="space-y-2 text-sm">
      <p>Download the list of all visible photos (hidden photos are excluded):</p>
      <div className="flex flex-wrap gap-2">
        <a className="rounded-full border border-gold-deep px-4 py-1.5 text-gold-deep" href="/api/admin/export?format=json">Manifest (JSON)</a>
        <a className="rounded-full border border-gold-deep px-4 py-1.5 text-gold-deep" href="/api/admin/export?format=csv">Spreadsheet (CSV)</a>
        <a className="rounded-full border border-gold-deep px-4 py-1.5 text-gold-deep" href="/api/admin/export?format=urls">Original URLs (TXT)</a>
      </div>
      <p className="text-xs text-muted">Tip: <code>wget -i wedding-photos-*.txt</code> downloads every original.</p>
    </section>
  );
}

interface StorageStep {
  name: string;
  ok: boolean;
  detail: string;
}

function Setup({ onError }: { onError(e: unknown): string }) {
  const [steps, setSteps] = useState<StorageStep[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [weakPin, setWeakPin] = useState(false);
  useEffect(() => {
    api<{ weakPin?: boolean }>("/api/admin/session").then((s) => setWeakPin(!!s.weakPin), () => {});
  }, []);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetchJson<{ steps: StorageStep[] }>("/api/admin/storage-check", { method: "POST", credentials: "same-origin" }, { timeoutMs: 40_000, retries: 0 });
      setSteps(res.steps);
    } catch (err) {
      setError(onError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3 text-sm">
      {weakPin && (
        <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-red-800">
          Your admin PIN is short. Before sharing the site, set <code>ADMIN_PIN</code> in Vercel to 8+ characters with letters and digits, then redeploy.
        </p>
      )}
      <p>Runs a real test upload from the server and says exactly which photo-storage setting is wrong, if any.</p>
      <button onClick={() => void run()} disabled={busy} className="rounded-full bg-gold-deep px-4 py-2 text-ivory disabled:opacity-40">{busy ? "Checking…" : "Check photo storage"}</button>
      {error && <p className="text-red-700">{error}</p>}
      {steps && (
        <ul className="divide-y divide-kasavu rounded-xl bg-white">
          {steps.map((s) => (
            <li key={s.name} className="flex gap-2 p-3">
              <span aria-hidden="true" className={s.ok ? "text-green-700" : "text-red-700"}>{s.ok ? "✓" : "✗"}</span>
              <div>
                <p className="font-medium">{s.name}<span className="sr-only">{s.ok ? ": passed" : ": failed"}</span></p>
                <p className="text-muted">{s.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">The CORS check covers the address this page is open on. Run it once from each site address guests use.</p>
    </section>
  );
}
