"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { startQueues } from "@/lib/client";
import { applyQueryName } from "@/lib/guest";
import { ConnectionPill } from "./ConnectionPill";
import { IconChat, IconInvite, IconPhotos } from "./icons";
import { WelcomeGate } from "./WelcomeGate";

const TABS = [
  { href: "/", label: "Invite", Icon: IconInvite },
  { href: "/chat", label: "Chat", Icon: IconChat },
  { href: "/photos", label: "Photos", Icon: IconPhotos },
] as const;

export function GuestShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    // Read ?to= without useSearchParams so pages stay statically rendered.
    applyQueryName(window.location.search);
    return startQueues();
  }, []);

  return (
    <>
      <ConnectionPill />
      <WelcomeGate />
      <div className="mx-auto max-w-md pb-[calc(5.75rem+env(safe-area-inset-bottom))]">{children}</div>
      <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-30 border-t border-kasavu bg-ivory/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(43,33,24,0.06)] backdrop-blur">
        <ul className="mx-auto grid max-w-md grid-cols-3">
          {TABS.map(({ href, label, Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`group flex flex-col items-center gap-1 pt-2 pb-2.5 text-[13px] transition-transform duration-150 active:scale-95 ${active ? "font-semibold text-gold-deep" : "text-muted"}`}
                >
                  {/* The active tab's pill grows in behind its icon. */}
                  <span
                    className={`grid h-10 w-[4.5rem] place-items-center rounded-full transition-all duration-300 ease-out ${
                      active ? "scale-100 bg-kasavu/80" : "scale-90 bg-transparent group-hover:bg-kasavu/30"
                    }`}
                  >
                    <Icon size={28} />
                  </span>
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
