"use client";
import { useGuest } from "@/lib/guest";

export function GuestGreeting() {
  const guest = useGuest();
  return <p className="font-display text-xl italic text-gold-deep">Dear {guest.name},</p>;
}
