import type { Metadata, Viewport } from "next";
import { weddingConfig } from "@/config/wedding.config";
import "./globals.css";

const { bride, groom } = weddingConfig.couple;

export const metadata: Metadata = {
  title: { default: `${bride} & ${groom}`, template: `%s · ${bride} & ${groom}` },
  description: `Wedding of ${bride} & ${groom}: schedule, maps, chat and photos.`,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: weddingConfig.theme.ivory,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
