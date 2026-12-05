/** Inline icons (no icon library in the bundle). */
const base = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const IconInvite = () => (
  <svg {...base} aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
);
export const IconChat = () => (
  <svg {...base} aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
);
export const IconPhotos = () => (
  <svg {...base} aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></svg>
);
export const IconRefresh = ({ spinning = false }: { spinning?: boolean }) => (
  <svg {...base} width={18} height={18} className={spinning ? "animate-spin" : undefined} aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
);
export const IconMap = () => (
  <svg {...base} width={18} height={18} aria-hidden="true"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Z" /><circle cx="12" cy="9" r="2.5" /></svg>
);
export const IconCalendar = () => (
  <svg {...base} width={18} height={18} aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
);
export const IconClose = () => (
  <svg {...base} aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const IconDownload = () => (
  <svg {...base} aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>
);
export const Cross = () => (
  <svg width="22" height="28" viewBox="0 0 22 28" aria-hidden="true" className="mx-auto text-gold"><path d="M9 0h4v8h9v4h-9v16H9V12H0V8h9z" fill="currentColor" /></svg>
);
