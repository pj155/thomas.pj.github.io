"use client";
import { useSyncExternalStore } from "react";
import { IconCalendar } from "./icons";

/** iPhone and iPad (iPadOS reports itself as a Mac, so also check for touch). */
function isAppleMobile(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}
const noSubscribe = () => () => {};

/**
 * Opens the phone's calendar with the event filled in: Google Calendar (app or site) on Android and
 * computers, and Apple Calendar on iPhone and iPad, where Google Calendar is not the default.
 */
export function AddToCalendar({ google, ics }: { google: string; ics: string }) {
  const apple = useSyncExternalStore(noSubscribe, isAppleMobile, () => false);
  const className =
    "flex flex-1 items-center justify-center gap-1.5 rounded-full border border-gold-deep px-3 py-2 text-sm font-medium text-gold-deep";
  return apple ? (
    <a href={ics} className={className}>
      <IconCalendar /> Add to calendar
    </a>
  ) : (
    <a href={google} target="_blank" rel="noopener noreferrer" className={className}>
      <IconCalendar /> Add to calendar
    </a>
  );
}
