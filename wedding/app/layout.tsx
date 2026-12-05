import type { Metadata, Viewport } from "next";
import { coupleTitle, weddingConfig } from "@/config/wedding.config";
import "./globals.css";

const couple = coupleTitle();

export const metadata: Metadata = {
  title: { default: couple, template: `%s · ${couple}` },
  description: `Wedding of ${couple}: schedule, maps, chat and photos.`,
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
