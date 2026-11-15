import axios from 'axios';
import { HiggsfieldError } from './errors.js';

export const TERMINAL_STATUSES = new Set(['completed', 'failed', 'nsfw', 'canceled']);
export const ACTIVE_STATUSES = ['queued', 'in_progress'];

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Map whatever the API reports onto the statuses stored in `media_generations`. */
export function normalizeStatus(raw) {
  const s = String(raw || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (['completed', 'complete', 'succeeded', 'success', 'done'].includes(s)) return 'completed';
  if (['failed', 'error', 'errored', 'timeout', 'timed_out'].includes(s)) return 'failed';
  if (['nsfw', 'moderated', 'content_moderated', 'blocked'].includes(s)) return 'nsfw';
  if (['canceled', 'cancelled'].includes(s)) return 'canceled';
  if (['in_progress', 'processing', 'running', 'started', 'generating'].includes(s)) return 'in_progress';
  return 'queued';
}

const isHttpsUrl = (v) => typeof v === 'string' && /^https:\/\/\S+$/i.test(v);

/** Find the finished clip in a status payload, tolerating the shapes different models return. */
export function extractVideoUrl(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const candidates = [
    payload.video?.url,
    payload.video,
    payload.videos?.[0]?.url,
    payload.videos?.[0],
    payload.video_url,
    payload.output?.video?.url,
    payload.output?.video_url,
    payload.output?.url,
    payload.output?.[0]?.url,
    payload.output?.[0],
    payload.output,
    payload.result?.video?.url,
    payload.result?.video_url,
    payload.result?.url,
    payload.results?.raw?.url,
    payload.results?.min?.url,
    payload.jobs?.[0]?.results?.raw?.url,
    payload.jobs?.[0]?.results?.min?.url,
    payload.url,
  ];
  return candidates.find(isHttpsUrl) || null;
}

function extractError(payload) {
  const e = payload?.error ?? payload?.detail ?? payload?.message;
  if (!e) return null;
  if (typeof e === 'string') return e.slice(0, 500);
  if (typeof e?.message === 'string') return e.message.slice(0, 500);
  try {
    return JSON.stringify(e).slice(0, 500);
  } catch {
    return null;
  }
}

function toHiggsfieldError(err, action) {
  if (err instanceof HiggsfieldError) return err;
  const res = err?.response;
  if (!res) {
    const timedOut = err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT';
    return new HiggsfieldError(
      timedOut ? `Higgsfield did not respond in time (${action}).` : `Could not reach Higgsfield (${action}).`,
      { code: timedOut ? 'timeout' : 'network', retryable: true },
    );
  }
  const status = res.status;
  const detail = extractError(res.data);
  const retryAfter = Number(res.headers?.['retry-after']);
  const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 30_000) : null;
  if (status === 401 || status === 403) {
    return new HiggsfieldError('Higgsfield rejected the API credentials.', { status, code: 'auth' });
  }
  if (status === 402) {
    return new HiggsfieldError('The Higgsfield account is out of credits.', { status, code: 'credits' });
  }
  if (status === 404) {
    return new HiggsfieldError(`Higgsfield could not find that ${action === 'submit' ? 'model' : 'request'}.`, {
      status,
      code: 'not_found',
    });
  }
  if (status === 429) {
    return new HiggsfieldError('Higgsfield is rate limiting requests. Try again shortly.', {
      status,
      code: 'rate_limited',
      retryable: true,
      retryAfterMs,
    });
  }
  if (status >= 500) {
    return new HiggsfieldError('Higgsfield is temporarily unavailable.', { status, code: 'upstream', retryable: true });
  }
  return new HiggsfieldError(detail || `Higgsfield rejected the request (${status}).`, { status, code: 'rejected' });
}

/**
 * Thin client for the asynchronous Higgsfield request lifecycle:
 * submit → request_id → poll /requests/{id}/status (or receive a webhook).
 */
export function createHiggsfieldClient({ baseUrl, credential, http, retryDelayMs = 400 }) {
  const client =
    http ||
    axios.create({
      baseURL: baseUrl,
      timeout: 20_000,
      headers: {
        Authorization: `Key ${credential}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });

  async function call(action, fn, { attempts }) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        lastError = toHiggsfieldError(err, action);
        if (!lastError.retryable || attempt === attempts) break;
        await sleep(lastError.retryAfterMs ?? retryDelayMs * 2 ** (attempt - 1));
      }
    }
    throw lastError;
  }

  function assertRequestId(requestId) {
    if (!REQUEST_ID_RE.test(String(requestId || ''))) {
      throw new HiggsfieldError('Invalid Higgsfield request id.', { code: 'bad_request_id' });
    }
  }

  return {
    /** Start a generation. Not retried on timeouts so a job is never paid for twice. */
    async submit({ model, input, webhookUrl }) {
      const path = `/${String(model).replace(/^\/+/, '')}`;
      const params = webhookUrl ? { hf_webhook: webhookUrl } : undefined;
      let res;
      try {
        res = await client.post(path, input, { params });
      } catch (err) {
        const e = toHiggsfieldError(err, 'submit');
        // A 429 means nothing was queued, so one retry is safe.
        if (e.code !== 'rate_limited') throw e;
        await sleep(e.retryAfterMs ?? retryDelayMs * 2);
        try {
          res = await client.post(path, input, { params });
        } catch (err2) {
          throw toHiggsfieldError(err2, 'submit');
        }
      }
      const data = res.data || {};
      const requestId = data.request_id || data.id;
      if (!requestId || !REQUEST_ID_RE.test(String(requestId))) {
        throw new HiggsfieldError('Higgsfield accepted the job but returned no request id.', { code: 'bad_response' });
      }
      return { requestId: String(requestId), status: normalizeStatus(data.status) };
    },

    async getStatus(requestId) {
      assertRequestId(requestId);
      const res = await call('status', () => client.get(`/requests/${requestId}/status`), { attempts: 3 });
      const data = res.data || {};
      let status = normalizeStatus(data.status);
      const videoUrl = extractVideoUrl(data);
      let error = null;
      if (status === 'completed' && !videoUrl) {
        status = 'failed';
        error = 'Higgsfield finished the job but returned no video.';
      } else if (status === 'failed') {
        error = extractError(data) || 'Generation failed.';
      } else if (status === 'nsfw') {
        error = 'The prompt or result was blocked by content moderation.';
      }
      return { status, videoUrl: status === 'completed' ? videoUrl : null, error };
    },

    async cancel(requestId) {
      assertRequestId(requestId);
      await call('cancel', () => client.post(`/requests/${requestId}/cancel`), { attempts: 2 });
    },
  };
}

/**
 * Stand-in used when HIGGSFIELD_MOCK=true. Stateless (works on serverless):
 * progress is derived from how long ago the row was created.
 */
export function createMockHiggsfieldClient({
  sampleUrl = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
} = {}) {
  return {
    async submit() {
      return { requestId: `mock_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, status: 'queued' };
    },
    async getStatus(_requestId, { createdAt } = {}) {
      const age = Date.now() - new Date(createdAt || Date.now()).getTime();
      if (age < 3_000) return { status: 'queued', videoUrl: null, error: null };
      if (age < 9_000) return { status: 'in_progress', videoUrl: null, error: null };
      return { status: 'completed', videoUrl: sampleUrl, error: null };
    },
    async cancel() {},
  };
}
