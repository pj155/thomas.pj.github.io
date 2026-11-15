import { HttpError, HiggsfieldError } from './errors.js';
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from './higgsfield.js';
import { canAccessRoom } from './rooms.js';
import { composePrompt } from './validation.js';

const TABLE = 'media_generations';

export const publicRow = (row) => {
  if (!row) return row;
  const { request_id: _r, model: _m, ...rest } = row;
  return rest;
};

export function higgsfieldToHttp(err) {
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

/** Everything that creates, tracks and finishes Higgsfield jobs. */
export function createGenerationService({ getSupabase, higgsfield, config }) {
  const db = () => getSupabase();

  /** Usernames of everyone whose notes or messages went into a film. */
  async function filmCredits(filmId) {
    const { data: contributions, error } = await db().from('film_contributions').select().eq('film_id', filmId);
    if (error) throw error;
    const messageIds = contributions.map((c) => c.source_message_id).filter(Boolean);
    let senders = [];
    if (messageIds.length) {
      const { data: messages, error: msgError } = await db().from('messages').select().in('id', messageIds);
      if (msgError) throw msgError;
      senders = messages.map((m) => m.sender_id);
    }
    const ids = [...new Set([...contributions.filter((c) => !c.source_message_id).map((c) => c.author_id), ...senders])];
    if (!ids.length) return [];
    const { data: profiles, error: profError } = await db().from('profiles').select().in('id', ids);
    if (profError) throw profError;
    return profiles.map((p) => p.username).filter(Boolean).slice(0, 12);
  }

  /** A finished film is posted into the room it was made in, with credits. */
  async function announceFilm(row) {
    try {
      const { data: film, error } = await db().from('films').select().eq('id', row.film_id).maybeSingle();
      if (error) throw error;
      if (!film) return;
      const credits = await filmCredits(film.id);
      const { error: insertError } = await db()
        .from('messages')
        .insert({
          sender_id: row.user_id,
          room_id: film.room_id,
          content: '',
          card_data: {
            type: 'video',
            title: film.title,
            video_url: row.video_url,
            film_id: film.id,
            generation_id: row.id,
            credits,
          },
        });
      if (insertError) throw insertError;
    } catch (err) {
      // The film itself is saved; failing to announce it must not fail the poll.
      console.error(`[films] could not post finished film ${row.film_id} to its room:`, err?.message || err);
    }
  }

  /**
   * Ask Higgsfield for the current state of a job and persist any change.
   * Transient upstream errors leave the row untouched and report `stale`.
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
      if (!stale) await db().from(TABLE).update({ updated_at: new Date().toISOString() }).eq('id', row.id);
      return { row, stale };
    }

    const { data, error } = await db()
      .from(TABLE)
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .in('status', ACTIVE_STATUSES) // never overwrite a final state; also makes the transition happen once
      .select()
      .maybeSingle();
    if (error) throw error;
    if (data) {
      if (data.status === 'completed' && data.film_id) await announceFilm(data);
      return { row: data, stale: false };
    }

    // Someone else (webhook / another poll) finalised it first.
    const { data: current, error: readError } = await db().from(TABLE).select().eq('id', row.id).maybeSingle();
    if (readError) throw readError;
    return { row: current || row, stale: false };
  }

  /** Submit a job to Higgsfield and record it. `film` ties it to a shared film. */
  async function start({ userId, input, film = null }) {
    const { data: profile, error: profileError } = await db().from('profiles').select().eq('id', userId).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new HttpError(403, 'Finish setting up your profile first.', 'no_profile');

    const { count, error: countError } = await db()
      .from(TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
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
      ...(config.higgsfield.extraInput || {}),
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

    const { data, error } = await db()
      .from(TABLE)
      .insert({
        user_id: userId,
        film_id: film?.id ?? null,
        prompt: input.prompt,
        style_tags: input.styleTags,
        duration: input.duration,
        aspect_ratio: input.aspectRatio,
        source_image: input.imageUrl ?? null,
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
    return data;
  }

  /** Load a generation the user may see: their own, or one made for a film in a room they are in. */
  async function loadVisible(id, userId) {
    const { data: row, error } = await db().from(TABLE).select().eq('id', id).maybeSingle();
    if (error) throw error;
    if (!row) throw new HttpError(404, 'Generation not found.', 'not_found');
    if (row.user_id === userId) return row;
    if (row.film_id) {
      const { data: film, error: filmError } = await db().from('films').select().eq('id', row.film_id).maybeSingle();
      if (filmError) throw filmError;
      if (film && canAccessRoom(film.room_id, userId)) return row;
    }
    throw new HttpError(404, 'Generation not found.', 'not_found');
  }

  return { refresh, start, loadVisible, table: TABLE };
}
