import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { coupleTitle, weddingConfig } from "@/config/wedding.config";
import "./globals.css";

const couple = coupleTitle();

/**
 * Rachana: classic traditional-orthography Malayalam (Rachana Akshara Vedi, K. H. Hussain;
 * OFL, see app/fonts/Rachana-LICENSE.txt). unicode-range limits it to Malayalam, so Latin
 * text keeps its own fonts and pages without Malayalam never download it.
 */
const malayalam = localFont({
  src: [
    { path: "./fonts/Rachana-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Rachana-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-malayalam",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0D00-0D7F, U+200C-200D, U+25CC" }],
});

const description = `Wedding of ${couple}: schedule, maps, chat and photos.`;

// On Vercel, metadataBase (for absolute preview-image URLs) defaults to the production domain.
export const metadata: Metadata = {
  title: { default: couple, template: `%s · ${couple}` },
  description,
  openGraph: { type: "website", siteName: couple, title: couple, description, locale: "en_IN" },
  twitter: { card: "summary_large_image", title: couple, description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: weddingConfig.theme.ivory,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={malayalam.variable}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
