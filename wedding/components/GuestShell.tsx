"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { startQueues } from "@/lib/client";
import { applyQueryName } from "@/lib/guest";
import { ConnectionPill } from "./ConnectionPill";
import { IconChat, IconInvite, IconPhotos } from "./icons";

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
      <div className="mx-auto max-w-md pb-[calc(4.5rem+env(safe-area-inset-bottom))]">{children}</div>
      <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-30 border-t border-kasavu bg-ivory/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <ul className="mx-auto grid max-w-md grid-cols-3">
          {TABS.map(({ href, label, Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-0.5 py-2.5 text-xs ${active ? "font-semibold text-gold-deep" : "text-muted"}`}
                >
                  <Icon />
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
