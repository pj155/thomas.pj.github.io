"use client";
import { reopenWelcome, useGuest } from "@/lib/guest";

export function GuestGreeting() {
  const guest = useGuest();
  return <p className="font-display text-2xl italic text-gold-deep">Dear {guest.name},</p>;
}

/** Reopens the welcome screen: "Not you? Change name" (or "Add your name" after skipping). */
export function ChangeNameLink() {
  const guest = useGuest();
  if (!guest.token) return null; // server render: the guest is only known in the browser
  return (
    <button type="button" onClick={reopenWelcome} className="mt-1 min-h-10 px-3 text-xs text-muted underline underline-offset-4">
      {guest.source === "default" ? "Add your name" : "Not you? Change name"}
    </button>
  );
}
