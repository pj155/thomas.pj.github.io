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
}

const KEY = "wedding:guest:v1";
const SERVER: Guest = { name: weddingConfig.defaultGuestName, token: "", source: "default" };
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
  current = {
    token: isUuid(raw.token) ? raw.token : randomId(),
    name: name ?? weddingConfig.defaultGuestName,
    source: name && (raw.source === "user" || raw.source === "link") ? raw.source : "default",
  };
  save(current);
  return current;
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

/** Returns false if the name is empty after sanitizing. */
export function setGuestName(name: string, source: "user" | "link" = "user"): boolean {
  const clean = sanitizeGuestName(name);
  if (!clean) return false;
  current = { ...load(), name: clean, source };
  save(current);
  listeners.forEach((fn) => fn());
  return true;
}

export function applyQueryName(search: string): void {
  const name = sanitizeGuestName(new URLSearchParams(search).get("to"));
  if (name && load().source !== "user") setGuestName(name, "link");
}
