import { GuestShell } from "@/components/GuestShell";

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return <GuestShell>{children}</GuestShell>;
}
