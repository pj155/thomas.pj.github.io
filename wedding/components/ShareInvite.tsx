"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { coupleTitle } from "@/config/wedding.config";
import { shareMessage, shareTargets } from "@/lib/share";
import { LogoFacebook, LogoInstagram, LogoMessenger, LogoWhatsApp, LogoX } from "./brand-icons";
import { IconClose, IconLink, IconMore, IconShare } from "./icons";
import { actionDisc, actionTile } from "./ui";

const noSubscribe = () => () => {};
const isPhone = () => /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const canShare = () => typeof navigator.share === "function";

/** Clipboard API, falling back to execCommand for older in-app browsers. */
async function copyText(text: string, host: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    host.appendChild(ta); // inside the open dialog: the rest of the page is inert
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      /* no clipboard at all */
    }
    ta.remove();
    return ok;
  }
}

const tile = "flex flex-col items-center gap-2 text-[13px] font-medium text-ink transition-transform duration-150 active:scale-90";
const disc = "grid size-16 place-items-center rounded-full text-white shadow-md";

/** "Share invitation" button and its sheet: WhatsApp, Instagram, X, Facebook, Messenger, copy link. */
export function ShareInvite() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const phone = useSyncExternalStore(noSubscribe, isPhone, () => false);
  const nativeShare = useSyncExternalStore(noSubscribe, canShare, () => false);
  const t = url ? shareTargets(url) : null;

  function open() {
    setUrl(`${window.location.origin}/`);
    setNote("");
    dialog.current?.showModal();
  }
  const copy = (then: (ok: boolean) => string) => {
    if (dialog.current) void copyText(url, dialog.current).then((ok) => setNote(then(ok)));
  };
  const systemShare = () => navigator.share({ title: coupleTitle(), text: shareMessage(), url }).catch(() => {});

  // Instagram has no share link: copy the link, then the phone's share sheet (Instagram is listed there).
  function instagram() {
    copy((ok) => (ok ? "Link copied. Choose Instagram, or paste the link into a chat or a story's link sticker." : `Copy this link: ${url}`));
    if (nativeShare) void systemShare();
    else window.open("https://www.instagram.com/direct/inbox/", "_blank", "noopener,noreferrer");
  }

  // Messenger opens straight to "send to" in its app; if it doesn't open, the link is already copied.
  function messenger() {
    copy((ok) => (ok ? "Link copied. If Messenger didn't open, paste it into a Messenger chat." : `Copy this link: ${url}`));
    if (phone && t) {
      window.location.href = t.messengerApp;
    } else {
      window.open("https://www.messenger.com/", "_blank", "noopener,noreferrer");
    }
  }

  return (
    <>
      <button type="button" onClick={open} className={actionTile}>
        <span className={actionDisc}><IconShare /></span>
        Share invite
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="share-title"
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        className="mx-auto mt-auto mb-0 w-full max-w-md rounded-t-3xl bg-ivory p-0 text-ink shadow-2xl backdrop:bg-ink/40 open:animate-sheet-up backdrop:animate-fade-in"
      >
        <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="mx-auto h-1.5 w-10 rounded-full bg-kasavu" aria-hidden="true" />
          <div className="mt-2 flex items-center justify-between">
            <h2 id="share-title" className="font-display text-2xl">Share the invitation</h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="-mr-2 grid size-12 place-items-center rounded-full text-muted transition-transform active:scale-90">
              <IconClose />
            </button>
          </div>
          {t && (
            <ul className="mt-4 grid grid-cols-3 gap-y-6 [&>li]:animate-pop [&>li:nth-child(2)]:[animation-delay:50ms] [&>li:nth-child(3)]:[animation-delay:100ms] [&>li:nth-child(4)]:[animation-delay:150ms] [&>li:nth-child(5)]:[animation-delay:200ms] [&>li:nth-child(6)]:[animation-delay:250ms] [&>li:nth-child(7)]:[animation-delay:300ms]">
              <li className="flex justify-center">
                <a href={t.whatsapp} target="_blank" rel="noopener noreferrer" className={tile}>
                  <span className={`${disc} bg-[#25D366]`}><LogoWhatsApp /></span>WhatsApp
                </a>
              </li>
              <li className="flex justify-center">
                <button type="button" onClick={instagram} className={tile}>
                  <span className={`${disc} bg-[radial-gradient(circle_at_30%_107%,#fdf497_0%,#fdf497_5%,#fd5949_45%,#d6249f_60%,#285aeb_90%)]`}><LogoInstagram /></span>Instagram
                </button>
              </li>
              <li className="flex justify-center">
                <a href={t.x} target="_blank" rel="noopener noreferrer" className={tile}>
                  <span className={`${disc} bg-black`}><LogoX /></span>X (Twitter)
                </a>
              </li>
              <li className="flex justify-center">
                <a href={t.facebook} target="_blank" rel="noopener noreferrer" className={tile}>
                  <span className={`${disc} bg-[#0866FF]`}><LogoFacebook /></span>Facebook
                </a>
              </li>
              <li className="flex justify-center">
                <button type="button" onClick={messenger} className={tile}>
                  <span className={`${disc} bg-[linear-gradient(45deg,#0866ff,#a033ff_60%,#ff5c87)]`}><LogoMessenger /></span>Messenger
                </button>
              </li>
              <li className="flex justify-center">
                <button type="button" onClick={() => copy((ok) => (ok ? "Link copied." : `Copy this link: ${url}`))} className={tile}>
                  <span className={`${disc} bg-gold-deep`}><IconLink /></span>Copy link
                </button>
              </li>
              {nativeShare && (
                <li className="col-span-3 flex justify-center">
                  <button type="button" onClick={() => void systemShare()} className="flex min-h-12 items-center gap-2 rounded-full border border-kasavu px-5 text-[15px] text-ink transition-transform active:scale-95">
                    <IconMore /> More apps
                  </button>
                </li>
              )}
            </ul>
          )}
          <p role="status" aria-live="polite" className="mt-4 min-h-5 text-center text-sm text-gold-deep">{note}</p>
        </div>
      </dialog>
    </>
  );
}
