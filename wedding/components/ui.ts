/** Shared class names so buttons look and feel the same everywhere (48px+ tap targets, press feedback). */

const press = "transition-transform duration-150 active:scale-95";

export const primaryButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-gold-deep px-5 py-3 text-[15px] font-semibold text-ivory shadow-sm disabled:opacity-40 ${press}`;
export const outlineButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-gold-deep px-5 py-3 text-[15px] font-semibold text-gold-deep ${press}`;
export const iconButton = `grid size-12 place-items-center rounded-full border border-kasavu bg-white/70 text-gold-deep ${press}`;

/** Big round quick action with its label underneath. */
export const actionTile = `group flex flex-col items-center gap-2 text-sm font-medium text-ink ${press}`;
export const actionDisc = "grid size-16 place-items-center rounded-full border border-kasavu bg-white text-gold-deep shadow-sm transition-colors group-hover:border-gold";

/** Inputs at 16px so iPhones don't zoom in when they're tapped. */
export const textInput = "w-full rounded-2xl border-2 border-kasavu bg-white px-4 py-3 text-base outline-none transition-colors focus:border-gold-deep";
