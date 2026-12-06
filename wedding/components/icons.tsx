/** Inline icons (no icon library in the bundle). */
import { weddingConfig } from "@/config/wedding.config";

interface IconProps {
  /** Pixel size; each icon has a sensible default. */
  size?: number;
  className?: string;
}

/** Outline icon on a 24×24 grid; `size` scales it (nav 28px, buttons 22px). */
const outline = (defaultSize: number, children: React.ReactNode) =>
  function Icon({ size = defaultSize, className }: IconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        {children}
      </svg>
    );
  };

export const IconInvite = outline(28, <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>);
export const IconChat = outline(28, <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />);
export const IconPhotos = outline(28, <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>);
const RefreshSvg = outline(22, <><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></>);
export const IconRefresh = ({ spinning = false, size }: { spinning?: boolean; size?: number }) => (
  <RefreshSvg size={size} className={spinning ? "animate-spin" : undefined} />
);
export const IconMap = outline(22, <><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Z" /><circle cx="12" cy="9" r="2.5" /></>);
export const IconCalendar = outline(22, <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>);
export const IconClock = outline(18, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const IconChevron = outline(22, <path d="m6 9 6 6 6-6" />);
export const IconSend = outline(20, <path d="M4 12 20 4l-6 16-3-7-7-1Z" />);
export const IconShare = outline(28, <><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5" /></>);
export const IconLink = outline(30, <><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></>);
export const IconMore = outline(26, <><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="19" cy="12" r="1.2" fill="currentColor" /></>);
export const IconClose = outline(24, <path d="M6 6l12 12M18 6 6 18" />);
export const IconDownload = outline(22, <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />);
/**
 * One budded terminal (the top one; rotated for the side arms): flaring arm, two side buds, a
 * pointed centre bud. Plain elements, not a component, so the link-preview renderer can draw it.
 */
const slivaBud = [
  <path key="flare" d="M55.5 46 64.5 46 67.5 38.5 52.5 38.5Z" />,
  <circle key="bud-l" cx="53.6" cy="36.6" r="4.1" />,
  <circle key="bud-r" cx="66.4" cy="36.6" r="4.1" />,
  <path key="bud-c" d="M60 26C64.8 29.8 65.4 34.4 60 38.6 54.6 34.4 55.2 29.8 60 26Z" />,
];

/**
 * Mar Thoma Sliva (St. Thomas Cross) of the Saint Thomas Christians: a cross with budded arms,
 * the Holy Spirit as a dove descending upon it, rising from a lotus on the steps of Golgotha.
 */
export const StThomasCross = ({ className = "", width, height }: { className?: string; width?: number; height?: number }) => (
  <svg viewBox="0 0 120 156" width={width} height={height} role="img" aria-label="Mar Thoma Sliva (St. Thomas Cross)" className={`mx-auto text-gold-deep ${className}`}>
    <g fill="currentColor">
      {/* dove, descending */}
      <path d="M56.6 6.6 54.2 1 60 3.2 65.8 1 63.4 6.6Z" />
      <ellipse cx="60" cy="11.6" rx="3.7" ry="6.4" />
      <circle cx="60" cy="18.8" r="3" />
      <path d="M58.7 21.2h2.6L60 24Z" />
      <path d="M57.5 10C52 4.5 42 1.5 31 3 28.6 5.6 30 8 33 8 32.4 10.6 34.6 11.9 38 11.4 38.2 13.8 40.6 14.9 44 14.2 44.8 16.2 47.2 17 50.5 16.2 52.6 17.6 55 18 57.5 17Z" />
      <path d="M62.5 10C68 4.5 78 1.5 89 3 91.4 5.6 90 8 87 8 87.6 10.6 85.4 11.9 82 11.4 81.8 13.8 79.4 14.9 76 14.2 75.2 16.2 72.8 17 69.5 16.2 67.4 17.6 65 18 62.5 17Z" />
      {/* cross with budded arms */}
      <rect x="55.5" y="42" width="9" height="72" rx="1" />
      <rect x="30" y="67.5" width="60" height="9" rx="1" />
      <g>{slivaBud}</g>
      <g transform="rotate(-90 60 72)">{slivaBud}</g>
      <g transform="rotate(90 60 72)">{slivaBud}</g>
      {/* lotus */}
      <path d="M60 99c-6 8-6 16 0 23 6-7 6-15 0-23Z" />
      <path d="M58 122.5c-8-4-14-11-16-19 8 2 14 9 16 19Z" />
      <path d="M62 122.5c8-4 14-11 16-19-8 2-14 9-16 19Z" />
      <path d="M56 123.5c-10-1-20-6-25-13 9 0 19 5 25 13Z" opacity=".85" />
      <path d="M64 123.5c10-1 20-6 25-13-9 0-19 5-25 13Z" opacity=".85" />
      <rect x="38" y="123.5" width="44" height="4" rx="2" />
      {/* steps of Golgotha */}
      <rect x="44" y="131" width="32" height="6" rx="1" />
      <rect x="36" y="139.5" width="48" height="6" rx="1" opacity=".85" />
      <rect x="28" y="148" width="64" height="6" rx="1" opacity=".7" />
    </g>
    <circle cx="60" cy="72" r="2.2" fill={weddingConfig.theme.ivory} />
  </svg>
);
