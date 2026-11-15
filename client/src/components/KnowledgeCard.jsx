import { BookOpenText, Clapperboard, Languages, Sparkles, Soup } from 'lucide-react';
import { CARD_TYPES } from '../lib/rooms';
import { safeMediaUrl } from '../lib/messages';
import { MotifBand } from './Motif';

const ICONS = { recipe: Soup, idiom: Languages, custom: Sparkles, story: BookOpenText, video: Clapperboard };

const text = (v, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Renders `messages.card_data`. Card content is user-written, so it is only ever rendered as text. */
export function KnowledgeCard({ card, motifId, compact = false }) {
  if (!card || typeof card !== 'object') return null;
  const Icon = ICONS[card.type] || Sparkles;

  if (card.type === 'video') {
    const src = safeMediaUrl(card.video_url);
    const credits = Array.isArray(card.credits) ? card.credits.filter((c) => typeof c === 'string').slice(0, 12).map((c) => c.slice(0, 24)) : [];
    return (
      <figure className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        {src ? (
          <video src={src} controls playsInline preload="metadata" className="aspect-video w-full bg-black" />
        ) : (
          <div className="flex aspect-video items-center justify-center bg-ink/5 text-sm text-muted">Video unavailable</div>
        )}
        <figcaption className="flex items-start gap-2 p-3 text-sm">
          <Clapperboard size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0">
            <span className={`block ${card.film_id ? 'font-display text-lg leading-snug' : ''} ${compact ? 'line-clamp-2' : ''}`}>
              {text(card.title, 200) || 'Generated video'}
            </span>
            {credits.length > 0 && <span className="block text-xs text-muted">Made together by {credits.join(', ')}</span>}
          </span>
        </figcaption>
      </figure>
    );
  }

  const spec = CARD_TYPES[card.type] || CARD_TYPES.custom;
  const detail = text(card.detail, 1500);
  const body = text(card.body);
  return (
    <article className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <MotifBand motifId={motifId} />
      <div className="space-y-2 p-4">
        <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-accent">
          <Icon size={13} aria-hidden="true" />
          {spec.label}
          {card.origin && <span className="font-normal normal-case tracking-normal text-muted">· {text(card.origin, 80)}</span>}
        </p>
        <h4 className="font-display text-xl leading-snug">{text(card.title, 200)}</h4>
        {detail && (
          <div className={compact ? 'hidden' : ''}>
            <p className="text-xs font-medium text-muted">{spec.detailLabel}</p>
            <p className="whitespace-pre-wrap text-sm">{detail}</p>
          </div>
        )}
        {body && <p className={`whitespace-pre-wrap text-sm text-ink/90 ${compact ? 'line-clamp-3' : ''}`}>{body}</p>}
      </div>
    </article>
  );
}
