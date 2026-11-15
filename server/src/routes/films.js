import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { HttpError } from '../errors.js';
import { publicRow } from '../generationService.js';
import { ACTIVE_STATUSES } from '../higgsfield.js';
import { canAccessRoom } from '../rooms.js';
import { assertUuid } from '../validation.js';

const MIN_BRIEF = 10;

/**
 * Shared films. Films, their briefs and contributions are read and written by
 * the browser directly (guarded by RLS); the server only does the two things
 * that need secrets: drafting a scene with Claude and starting the Higgsfield job.
 */
export function filmsRouter({ getSupabase, config, requireUser, service, draftBrief, limiter }) {
  const router = Router();
  const db = () => getSupabase();

  const draftLimiter = rateLimit({
    windowMs: 60 * 60_000,
    limit: 40,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, _res, next) =>
      next(new HttpError(429, 'That is a lot of drafts. Try again in a little while.', 'rate_limited')),
  });

  async function loadFilm(req) {
    const id = assertUuid(req.params.id);
    const { data: film, error } = await db().from('films').select().eq('id', id).maybeSingle();
    if (error) throw error;
    // Same answer for "missing" and "not yours" so private films cannot be probed.
    if (!film || !canAccessRoom(film.room_id, req.user.id)) throw new HttpError(404, 'Film not found.', 'not_found');
    return film;
  }

  /** Contributions with their source messages and the names of whoever said them. */
  async function loadMaterial(filmId) {
    const { data: contributions, error } = await db()
      .from('film_contributions')
      .select()
      .eq('film_id', filmId)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw error;

    const messageIds = contributions.map((c) => c.source_message_id).filter(Boolean);
    const messages = new Map();
    if (messageIds.length) {
      const { data, error: msgError } = await db().from('messages').select().in('id', messageIds);
      if (msgError) throw msgError;
      data.forEach((m) => messages.set(m.id, m));
    }
    const withSource = contributions
      .map((c) => ({ ...c, source: c.source_message_id ? messages.get(c.source_message_id) : null }))
      .filter((c) => !c.source_message_id || c.source); // message since deleted
    const personIds = [...new Set(withSource.map((c) => c.source?.sender_id || c.author_id))];
    const names = new Map();
    if (personIds.length) {
      const { data, error: profError } = await db().from('profiles').select().in('id', personIds);
      if (profError) throw profError;
      data.forEach((p) => names.set(p.id, p.username));
    }
    return withSource.map((c) => ({ ...c, who: names.get(c.source?.sender_id || c.author_id) }));
  }

  // Turn what the room has gathered into a scene description and save it as the film's brief.
  router.post('/films/:id/draft', requireUser, draftLimiter, async (req, res, next) => {
    try {
      const film = await loadFilm(req);
      const contributions = await loadMaterial(film.id);
      if (!contributions.length) {
        throw new HttpError(400, 'Add something to the film first: a note, or a message from the conversation.', 'no_material');
      }
      const { brief, source } = await draftBrief({ title: film.title, duration: film.duration, contributions });
      if (!brief) throw new HttpError(422, 'There was not enough to work with. Add a few more details.', 'no_material');

      const { data, error } = await db()
        .from('films')
        .update({ brief, brief_updated_by: req.user.id })
        .eq('id', film.id)
        .select()
        .single();
      if (error) throw error;
      res.json({ film: data, source });
    } catch (err) {
      next(err);
    }
  });

  // Film the current brief. The result is visible to the whole room.
  router.post('/films/:id/generate', requireUser, limiter, async (req, res, next) => {
    try {
      const film = await loadFilm(req);
      const prompt = String(film.brief || '').replace(/\s+/g, ' ').trim();
      if (prompt.length < MIN_BRIEF) {
        throw new HttpError(400, 'Write the scene description first, or draft one from what the room has gathered.', 'no_brief');
      }

      const { count, error: countError } = await db()
        .from(service.table)
        .select('id', { count: 'exact', head: true })
        .eq('film_id', film.id)
        .in('status', ACTIVE_STATUSES)
        .gt('created_at', new Date(Date.now() - config.generationTimeoutMs).toISOString());
      if (countError) throw countError;
      if (count) throw new HttpError(409, 'This film is already being made. Hang tight.', 'already_running');

      const row = await service.start({
        userId: req.user.id,
        film,
        input: {
          prompt,
          styleTags: Array.isArray(film.style_tags) ? film.style_tags.slice(0, 6) : [],
          duration: film.duration,
          aspectRatio: film.aspect_ratio,
          imageUrl: null,
        },
      });
      res.status(202).json({ generation: publicRow(row) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
