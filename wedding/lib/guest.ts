/**
 * Zero-login guest identity in localStorage: a display name plus a random UUID
 * token (for "My uploads" and idempotency). A name typed by the guest beats ?to=.
 */
import { useSyncExternalStore } from "react";
import { sanitizeGuestName, weddingConfig } from "@/config/wedding.config";
import { randomId, safeStorage } from "./network";
import { isUuid } from "./validation";

export interface Guest {
  name: string;
  token: string;
  /** default: never named; link: from ?to=; user: typed by the guest. */
  source: "default" | "link" | "user";
  /** Has seen the welcome screen (gave a name or chose "Skip for now"). */
  welcomed: boolean;
}

const KEY = "wedding:guest:v1";
// welcomed on the server: the welcome screen is only ever decided in the browser, so no flash.
const SERVER: Guest = { name: weddingConfig.defaultGuestName, token: "", source: "default", welcomed: true };
const listeners = new Set<() => void>();
let current: Guest | null = null;

function save(g: Guest): void {
  try {
    safeStorage().setItem(KEY, JSON.stringify(g));
  } catch {
    /* memory-only this session */
  }
}

function load(): Guest {
  if (current) return current;
  if (typeof window === "undefined") return SERVER;
  let raw: Partial<Guest> = {};
  try {
    raw = JSON.parse(safeStorage().getItem(KEY) ?? "{}") as Partial<Guest>;
  } catch {
    /* corrupt: start fresh */
  }
  const name = sanitizeGuestName(raw.name);
  const source = name && (raw.source === "user" || raw.source === "link") ? raw.source : "default";
  current = {
    token: isUuid(raw.token) ? raw.token : randomId(),
    name: name ?? weddingConfig.defaultGuestName,
    source,
    // Guests who typed a name before the welcome screen existed never see it.
    welcomed: raw.welcomed === true || source === "user",
  };
  save(current);
  return current;
}

function update(patch: Partial<Guest>): void {
  current = { ...load(), ...patch };
  save(current);
  listeners.forEach((fn) => fn());
}

export const guestStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getSnapshot: load,
  getServerSnapshot: () => SERVER,
};

export function useGuest(): Guest {
  return useSyncExternalStore(guestStore.subscribe, guestStore.getSnapshot, guestStore.getServerSnapshot);
}

export function getGuest(): Guest {
  return load();
}

/** Returns false if the name is empty after sanitizing. A name the guest typed also ends the welcome. */
export function setGuestName(name: string, source: "user" | "link" = "user"): boolean {
  const clean = sanitizeGuestName(name);
  if (!clean) return false;
  update(source === "user" ? { name: clean, source, welcomed: true } : { name: clean, source });
  return true;
}

/** "Skip for now" on the welcome screen: don't ask again. */
export function markWelcomed(): void {
  update({ welcomed: true });
}

/** "Not you? Change name": show the welcome screen again. */
export function reopenWelcome(): void {
  update({ welcomed: false });
}

export function applyQueryName(search: string): void {
  const name = sanitizeGuestName(new URLSearchParams(search).get("to"));
  if (name && load().source !== "user") setGuestName(name, "link");
}
