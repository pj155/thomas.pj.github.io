"use client";
import { useEffect, useRef, useState } from "react";
import { coupleNames, sanitizeGuestName, weddingConfig } from "@/config/wedding.config";
import { getGuest, markWelcomed, setGuestName, useGuest } from "@/lib/guest";
import { isReservedName } from "@/lib/validation";
import { StThomasCross } from "./icons";
import { primaryButton, textInput } from "./ui";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * First visit: a full-screen welcome that asks the guest's name (prefilled from a personal ?to= link).
 * The name then greets them on the invite and signs their wishes and photos. "Skip for now" is
 * remembered; "Not you? Change name" on the invite brings it back.
 */
export function WelcomeGate() {
  const guest = useGuest();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [first, second] = coupleNames();
  const show = !guest.welcomed;

  useEffect(() => {
    const d = dialog.current;
    if (!show || !d || d.open) return;
    const g = getGuest();
    const fromLink = sanitizeGuestName(new URLSearchParams(window.location.search).get("to"));
    setName(fromLink ?? (g.source === "default" ? "" : g.name));
    setError(null);
    setLeaving(false);
    d.showModal();
  }, [show]);

  const close = () => {
    const d = dialog.current;
    if (!d?.open) return;
    if (reducedMotion()) return d.close();
    setLeaving(true);
    window.setTimeout(() => {
      d.close();
      setLeaving(false);
    }, 380);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeGuestName(name);
    if (!clean) return setError("Please enter your name");
    if (isReservedName(clean)) return setError("That name is reserved for the couple; please use your own");
    setGuestName(clean, "user");
    close();
  };

  const skip = () => {
    markWelcomed();
    close();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="welcome-title"
      onCancel={(e) => {
        e.preventDefault(); // Esc: same as "Skip for now", with the closing animation
        skip();
      }}
      className={`m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-ivory p-0 text-ink backdrop:bg-ivory ${leaving ? "animate-fade-out" : ""}`}
    >
      <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center px-6 py-10 text-center">
        <div className="animate-pop">
          <StThomasCross className="w-24" />
        </div>
        <p lang="ml" className="mt-6 animate-fade-up font-display text-4xl text-gold-deep [animation-delay:250ms]">
          സ്വാഗതം
        </p>
        <p className="mt-1 animate-fade-up text-xs uppercase tracking-[0.3em] text-muted [animation-delay:350ms]">Welcome</p>
        <h1 id="welcome-title" className="mt-5 animate-fade-up font-display text-5xl leading-tight [animation-delay:500ms]">
          {first}
          <span className="block text-3xl text-gold">&amp;</span>
          {second}
        </h1>
        <p className="mt-4 max-w-xs animate-fade-up text-base text-muted [animation-delay:650ms]">
          warmly invite you to celebrate their wedding
        </p>

        <form onSubmit={submit} noValidate className="mt-9 w-full animate-fade-up [animation-delay:850ms]">
          <label htmlFor="welcome-name" className="block font-display text-xl text-ink">
            May we know your name?
          </label>
          <input
            id="welcome-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="Your name"
            autoComplete="name"
            enterKeyHint="go"
            maxLength={weddingConfig.maxGuestNameLength}
            aria-invalid={error ? true : undefined}
            aria-describedby="welcome-error"
            className={`mt-3 text-center text-lg ${textInput}`}
          />
          <p id="welcome-error" role="alert" className="mt-2 min-h-5 text-sm text-red-700">
            {error}
          </p>
          <button type="submit" className={`mt-1 w-full py-4 text-base ${primaryButton}`}>
            Open my invitation
          </button>
        </form>
        <button type="button" onClick={skip} className="mt-3 min-h-12 animate-fade-up px-4 text-sm text-muted underline underline-offset-4 [animation-delay:950ms]">
          Skip for now
        </button>
      </div>
    </dialog>
  );
}
