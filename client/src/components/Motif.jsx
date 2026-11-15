import { useId } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { getMotif } from '../lib/motifs';
import { useTheme } from '../context/ThemeContext';

/** A rectangle filled with a motif's repeating pattern. Colour comes from `currentColor`. */
export function PatternFill({ motifId, scale = 1, className = '' }) {
  const id = useId().replace(/:/g, '');
  const motif = getMotif(motifId);
  const [w, h] = motif.tile;
  return (
    <svg className={className} width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width={w} height={h} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}>
          {motif.pattern}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/** Full-page backdrop that cross-fades when the motif changes. */
export function MotifBackdrop() {
  const { motifId } = useTheme();
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <AnimatePresence mode="sync">
        <motion.div
          key={motifId}
          className="absolute inset-0 text-accent"
          initial={{ opacity: 0, scale: 1.04 }}
          animate={{ opacity: 0.09, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        >
          <PatternFill motifId={motifId} scale={1.5} />
        </motion.div>
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-b from-bg/0 via-bg/60 to-bg" />
    </div>
  );
}

/** A thin decorative band of the current motif, used as a border. */
export function MotifBand({ motifId, className = '' }) {
  const theme = useTheme();
  const id = motifId || theme.motifId;
  const motif = getMotif(id);
  const scale = 14 / motif.tile[1];
  return (
    <div className={`h-3.5 overflow-hidden text-accent2 ${className}`} aria-hidden="true">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={id}
          className="h-full w-full"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 0.75, x: 0 }}
          exit={{ opacity: 0, x: 12 }}
          transition={{ duration: 0.35 }}
        >
          <PatternFill motifId={id} scale={scale} />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** A motif's glyph on a coloured disc — the profile badge. */
export function Badge({ motifId, size = 32, title, className = '' }) {
  const motif = getMotif(motifId);
  return (
    <span
      data-motif={motif.id}
      title={title ?? motif.name}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-accent text-white ring-2 ring-surface ${className}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.68} height={size * 0.68} aria-hidden="true">
        {motif.glyph}
      </svg>
      <span className="sr-only">{motif.name} badge</span>
    </span>
  );
}
