import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { MOTIF_LIST } from '../lib/motifs';
import { Badge, PatternFill } from './Motif';

/** Radio group of motif cards. Each card previews its own palette and pattern. */
export function MotifPicker({ value, onChange, compact = false, name = 'motif' }) {
  return (
    <div
      role="radiogroup"
      aria-label="Cultural motif"
      className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}
    >
      {MOTIF_LIST.map((m) => {
        const selected = m.id === value;
        return (
          <motion.label
            key={m.id}
            data-motif={m.id}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            className={`relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl border bg-bg p-3 text-ink transition-shadow ${
              selected ? 'border-accent shadow-card ring-2 ring-accent/30' : 'border-line'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={m.id}
              checked={selected}
              onChange={() => onChange(m.id)}
              className="peer sr-only"
            />
            <span className="pointer-events-none absolute inset-0 text-accent opacity-[0.13]">
              <PatternFill motifId={m.id} />
            </span>
            <Badge motifId={m.id} size={40} title="" className="relative" />
            <span className="relative min-w-0 flex-1">
              <span className="block font-display text-lg leading-snug">{m.name}</span>
              <span className="block text-xs text-muted">{m.tradition}</span>
              {!compact && <span className="mt-1 block text-xs leading-snug text-ink/80">{m.blurb}</span>}
            </span>
            {selected && (
              <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-white">
                <Check size={14} aria-hidden="true" />
              </span>
            )}
            <span className="pointer-events-none absolute inset-0 rounded-xl peer-focus-visible:ring-2 peer-focus-visible:ring-accent" />
          </motion.label>
        );
      })}
    </div>
  );
}
