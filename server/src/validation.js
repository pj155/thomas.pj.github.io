import { HttpError } from './errors.js';

export const DURATIONS = [5, 10, 15];
export const ASPECT_RATIOS = ['16:9', '9:16', '1:1'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-9a-f][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertUuid(value) {
  if (!UUID_RE.test(String(value || ''))) throw new HttpError(404, 'Generation not found.', 'not_found');
  return value;
}

function isPublicHttpsUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')) return false; // no raw IPs
    return true;
  } catch {
    return false;
  }
}

/** Validate and normalise the body of POST /api/generations. */
export function parseGenerationInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const bad = (msg) => new HttpError(400, msg, 'invalid_input');

  const prompt = typeof b.prompt === 'string' ? b.prompt.replace(/\s+/g, ' ').trim() : '';
  if (prompt.length < 3) throw bad('Describe what you would like to see (at least 3 characters).');
  if (prompt.length > 1000) throw bad('Keep the prompt under 1000 characters.');

  let styleTags = [];
  if (b.style_tags !== undefined) {
    if (!Array.isArray(b.style_tags)) throw bad('style_tags must be a list.');
    styleTags = [
      ...new Set(
        b.style_tags
          .filter((t) => typeof t === 'string')
          .map((t) => t.replace(/[^\p{L}\p{N} '&-]/gu, '').trim().slice(0, 32))
          .filter(Boolean),
      ),
    ].slice(0, 6);
  }

  const duration = b.duration === undefined ? 5 : Number(b.duration);
  if (!DURATIONS.includes(duration)) throw bad(`Duration must be one of ${DURATIONS.join(', ')} seconds.`);

  const aspectRatio = b.aspect_ratio === undefined ? '16:9' : String(b.aspect_ratio);
  if (!ASPECT_RATIOS.includes(aspectRatio)) throw bad(`Aspect ratio must be one of ${ASPECT_RATIOS.join(', ')}.`);

  let imageUrl = null;
  if (b.image_url !== undefined && b.image_url !== null && String(b.image_url).trim() !== '') {
    imageUrl = String(b.image_url).trim();
    if (imageUrl.length > 2000 || !isPublicHttpsUrl(imageUrl)) {
      throw bad('The reference image must be a public https:// link.');
    }
  }

  return { prompt, styleTags, duration, aspectRatio, imageUrl };
}

/** The text actually sent to the model: the user's words plus their style tags. */
export function composePrompt({ prompt, styleTags }) {
  const style = styleTags.length ? ` Style: ${styleTags.join(', ')}.` : '';
  const base = /[.!?]$/.test(prompt) ? prompt : `${prompt}.`;
  // Video models reward explicit motion: without it they tend to produce a near-still image.
  return `${base}${style} Cinematic and alive: natural movement in people, fabric, smoke and light, with one smooth, motivated camera move. Authentic, respectful depiction with accurate cultural detail.`;
}
