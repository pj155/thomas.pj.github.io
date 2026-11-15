import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { HttpError } from '../errors.js';
import { publicRow } from '../generationService.js';
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from '../higgsfield.js';
import { assertUuid, parseGenerationInput } from '../validation.js';

const PUBLIC_COLUMNS =
  'id, user_id, film_id, prompt, video_url, status, style_tags, duration, aspect_ratio, source_image, error, created_at, updated_at';
const MIN_REFRESH_INTERVAL_MS = 2_500;

export function generationLimiter() {
  return rateLimit({
    windowMs: 60 * 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, _res, next) =>
      next(new HttpError(429, 'You have reached the hourly generation limit. Try again later.', 'rate_limited')),
  });
}

export function generationsRouter({ getSupabase, higgsfield, config, requireUser, service, limiter }) {
  const router = Router();
  const TABLE = service.table;

  // List the caller's journal.
  router.get('/generations', requireUser, async (req, res, next) => {
    try {
      const { data, error } = await getSupabase()
        .from(TABLE)
        .select(PUBLIC_COLUMNS)
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      res.json({ generations: data.map(publicRow) });
    } catch (err) {
      next(err);
    }
  });

  // Start a solo generation.
  router.post('/generations', requireUser, limiter, async (req, res, next) => {
    try {
      const input = parseGenerationInput(req.body);
      const row = await service.start({ userId: req.user.id, input });
      res.status(202).json({ generation: publicRow(row) });
    } catch (err) {
      next(err);
    }
  });

  // Poll one generation. Each poll checks Higgsfield and saves progress.
  router.get('/generations/:id', requireUser, async (req, res, next) => {
    try {
      const row = await service.loadVisible(assertUuid(req.params.id), req.user.id);
      const recentlyChecked = Date.now() - new Date(row.updated_at).getTime() < MIN_REFRESH_INTERVAL_MS;
      const { row: fresh, stale } = recentlyChecked ? { row, stale: false } : await service.refresh(row);
      res.set('Cache-Control', 'no-store');
      res.json({ generation: publicRow(fresh), stale });
    } catch (err) {
      next(err);
    }
  });

  // Only the person who started a job may cancel it.
  router.post('/generations/:id/cancel', requireUser, async (req, res, next) => {
    try {
      const row = await service.loadVisible(assertUuid(req.params.id), req.user.id);
      if (row.user_id !== req.user.id) throw new HttpError(403, 'Only the person who started this can cancel it.', 'forbidden');
      if (TERMINAL_STATUSES.has(row.status)) return res.json({ generation: publicRow(row) });
      if (row.request_id) {
        try {
          await higgsfield.cancel(row.request_id);
        } catch (err) {
          console.warn(`[higgsfield] cancel failed for ${row.id}: ${err.code || err.message}`);
        }
      }
      const { data, error } = await getSupabase()
        .from(TABLE)
        .update({ status: 'canceled', error: null, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .in('status', ACTIVE_STATUSES)
        .select()
        .maybeSingle();
      if (error) throw error;
      res.json({ generation: publicRow(data || row) });
    } catch (err) {
      next(err);
    }
  });

  // Optional webhook. The payload is only a hint: the job's real state is
  // always re-read from Higgsfield, so a forged call cannot inject a video.
  router.post('/webhooks/higgsfield', async (req, res, next) => {
    try {
      const secret = config.higgsfield.webhookSecret;
      if (!secret || req.query.secret !== secret) throw new HttpError(401, 'Unauthorized.', 'unauthenticated');
      const requestId = String(req.body?.request_id || req.body?.id || '');
      if (!/^[A-Za-z0-9_-]{6,128}$/.test(requestId)) throw new HttpError(400, 'Missing request_id.', 'invalid_input');
      const { data: row, error } = await getSupabase().from(TABLE).select().eq('request_id', requestId).maybeSingle();
      if (error) throw error;
      if (row) await service.refresh(row);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
