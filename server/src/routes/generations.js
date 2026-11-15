import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { HttpError, HiggsfieldError } from '../errors.js';
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from '../higgsfield.js';
import { assertUuid, composePrompt, parseGenerationInput } from '../validation.js';

const TABLE = 'media_generations';
const PUBLIC_COLUMNS =
  'id, user_id, prompt, video_url, status, style_tags, duration, aspect_ratio, source_image, error, created_at, updated_at';
const MIN_REFRESH_INTERVAL_MS = 2_500;

const publicRow = (row) => {
  if (!row) return row;
  const { request_id: _r, model: _m, ...rest } = row;
  return rest;
};

function higgsfieldToHttp(err) {
  if (!(err instanceof HiggsfieldError)) return err;
  console.error(`[higgsfield] ${err.code} (${err.status ?? 'no status'}): ${err.message}`);
  switch (err.code) {
    case 'auth':
    case 'credits':
    case 'not_found':
      // Operator problems: don't leak details, the user cannot fix them.
      return new HttpError(502, 'Video generation is not available right now. Please try again later.', 'upstream_config');
    case 'rate_limited':
      return new HttpError(429, 'The studio is busy. Wait a moment and try again.', 'rate_limited');
    case 'rejected':
      return new HttpError(422, err.message, 'rejected');
    default:
      return new HttpError(502, 'Could not reach the video service. Please try again.', 'upstream');
  }
}

export function generationsRouter({ getSupabase, higgsfield, config, requireUser }) {
  const router = Router();

  const createLimiter = rateLimit({
    windowMs: 60 * 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, _res, next) =>
      next(new HttpError(429, 'You have reached the hourly generation limit. Try again later.', 'rate_limited')),
  });

  /**
   * Ask Higgsfield for the current state of a job and persist any change.
   * Returns the freshest row. Transient upstream errors leave the row untouched.
   */
  async function refresh(row) {
    if (TERMINAL_STATUSES.has(row.status)) return { row, stale: false };

    const age = Date.now() - new Date(row.created_at).getTime();
    let patch = null;
    let stale = false;

    if (!row.request_id) {
      patch = { status: 'failed', error: 'The job was never submitted.' };
    } else {
      try {
        const result = await higgsfield.getStatus(row.request_id, { createdAt: row.created_at });
        if (result.status !== row.status || result.videoUrl) {
          patch = { status: result.status, video_url: result.videoUrl, error: result.error };
        }
      } catch (err) {
        if (err instanceof HiggsfieldError && err.code === 'not_found') {
          patch = { status: 'failed', error: 'The video service no longer has this job.' };
        } else if (err instanceof HiggsfieldError) {
          console.warn(`[higgsfield] status check failed for ${row.id}: ${err.code}`);
          stale = true;
        } else {
          throw err;
        }
      }
    }

    const stillActive = !patch || !TERMINAL_STATUSES.has(patch.status);
    if (stillActive && age > config.generationTimeoutMs) {
      if (row.request_id) higgsfield.cancel(row.request_id).catch(() => {});
      patch = { status: 'failed', error: 'Generation timed out. Please try again.' };
      stale = false;
    }
    if (!patch) {
      // Touch updated_at so concurrent polls don't all hit Higgsfield.
      if (!stale) await getSupabase().from(TABLE).update({ updated_at: new Date().toISOString() }).eq('id', row.id);
      return { row, stale };
    }

    const { data, error } = await getSupabase()
      .from(TABLE)
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .in('status', ACTIVE_STATUSES) // never overwrite a final state
      .select()
      .maybeSingle();
    if (error) throw error;
    if (data) return { row: data, stale: false };

    // Someone else (webhook / another poll) finalised it first.
    const { data: current, error: readError } = await getSupabase().from(TABLE).select().eq('id', row.id).maybeSingle();
    if (readError) throw readError;
    return { row: current || row, stale: false };
  }

  async function loadOwned(req) {
    const id = assertUuid(req.params.id);
    const { data, error } = await getSupabase().from(TABLE).select().eq('id', id).eq('user_id', req.user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, 'Generation not found.', 'not_found');
    return data;
  }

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
      res.json({ generations: data });
    } catch (err) {
      next(err);
    }
  });

  // Start a generation.
  router.post('/generations', requireUser, createLimiter, async (req, res, next) => {
    try {
      const input = parseGenerationInput(req.body);
      const supabase = getSupabase();

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', req.user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile) throw new HttpError(403, 'Finish setting up your profile first.', 'no_profile');

      const { count, error: countError } = await supabase
        .from(TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('user_id', req.user.id)
        .in('status', ACTIVE_STATUSES)
        .gt('created_at', new Date(Date.now() - config.generationTimeoutMs).toISOString());
      if (countError) throw countError;
      if ((count ?? 0) >= config.maxActiveGenerationsPerUser) {
        throw new HttpError(
          429,
          `You already have ${count} videos in progress. Wait for one to finish before starting another.`,
          'too_many_active',
        );
      }

      const model = input.imageUrl ? config.higgsfield.imageToVideoModel : config.higgsfield.textToVideoModel;
      const payload = {
        prompt: composePrompt(input),
        duration: input.duration,
        aspect_ratio: input.aspectRatio,
        ...(input.imageUrl ? { image_url: input.imageUrl } : {}),
      };
      const webhookUrl =
        config.publicApiUrl && config.higgsfield.webhookSecret
          ? `${config.publicApiUrl}/api/webhooks/higgsfield?secret=${encodeURIComponent(config.higgsfield.webhookSecret)}`
          : undefined;

      let submitted;
      try {
        submitted = await higgsfield.submit({ model, input: payload, webhookUrl });
      } catch (err) {
        throw higgsfieldToHttp(err);
      }

      const { data, error } = await supabase
        .from(TABLE)
        .insert({
          user_id: req.user.id,
          prompt: input.prompt,
          style_tags: input.styleTags,
          duration: input.duration,
          aspect_ratio: input.aspectRatio,
          source_image: input.imageUrl,
          model,
          request_id: submitted.requestId,
          status: TERMINAL_STATUSES.has(submitted.status) ? 'queued' : submitted.status,
        })
        .select()
        .single();
      if (error) {
        // Don't leave a paid job running that nobody can see.
        higgsfield.cancel(submitted.requestId).catch(() => {});
        throw error;
      }
      res.status(202).json({ generation: publicRow(data) });
    } catch (err) {
      next(err);
    }
  });

  // Poll one generation. Each poll checks Higgsfield and saves progress.
  router.get('/generations/:id', requireUser, async (req, res, next) => {
    try {
      const row = await loadOwned(req);
      const recentlyChecked = Date.now() - new Date(row.updated_at).getTime() < MIN_REFRESH_INTERVAL_MS;
      const { row: fresh, stale } = recentlyChecked ? { row, stale: false } : await refresh(row);
      res.set('Cache-Control', 'no-store');
      res.json({ generation: publicRow(fresh), stale });
    } catch (err) {
      next(err);
    }
  });

  router.post('/generations/:id/cancel', requireUser, async (req, res, next) => {
    try {
      const row = await loadOwned(req);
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
      if (row) await refresh(row);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
