import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHiggsfieldClient, extractVideoUrl, normalizeStatus } from '../src/higgsfield.js';

const httpError = (status, data = {}, headers = {}) => Object.assign(new Error('http'), { response: { status, data, headers } });

test('normalizeStatus maps API spellings', () => {
  assert.equal(normalizeStatus('IN_PROGRESS'), 'in_progress');
  assert.equal(normalizeStatus('cancelled'), 'canceled');
  assert.equal(normalizeStatus('Completed'), 'completed');
  assert.equal(normalizeStatus(undefined), 'queued');
});

test('extractVideoUrl accepts several payload shapes and only https', () => {
  assert.equal(extractVideoUrl({ video: { url: 'https://a/b.mp4' } }), 'https://a/b.mp4');
  assert.equal(extractVideoUrl({ videos: [{ url: 'https://a/c.mp4' }] }), 'https://a/c.mp4');
  assert.equal(extractVideoUrl({ jobs: [{ results: { raw: { url: 'https://a/d.mp4' } } }] }), 'https://a/d.mp4');
  assert.equal(extractVideoUrl({ video: { url: 'javascript:alert(1)' } }), null);
  assert.equal(extractVideoUrl({}), null);
});

test('submit posts to the model path with the webhook param', async () => {
  const seen = [];
  const http = { post: async (...a) => { seen.push(a); return { data: { request_id: 'abc-123456', status: 'queued' } }; } };
  const hf = createHiggsfieldClient({ http });
  const out = await hf.submit({ model: 'vendor/model', input: { prompt: 'p' }, webhookUrl: 'https://x/hook' });
  assert.deepEqual(out, { requestId: 'abc-123456', status: 'queued' });
  assert.equal(seen[0][0], '/vendor/model');
  assert.deepEqual(seen[0][2], { params: { hf_webhook: 'https://x/hook' } });
});

test('submit is not retried on server errors but is retried once on 429', async () => {
  let n = 0;
  const hf = createHiggsfieldClient({ retryDelayMs: 1, http: { post: async () => { n += 1; throw httpError(500); } } });
  await assert.rejects(hf.submit({ model: 'm', input: {} }), { code: 'upstream' });
  assert.equal(n, 1);

  let m = 0;
  const hf2 = createHiggsfieldClient({
    retryDelayMs: 1,
    http: { post: async () => { m += 1; if (m === 1) throw httpError(429); return { data: { request_id: 'abcdef1' } }; } },
  });
  assert.equal((await hf2.submit({ model: 'm', input: {} })).requestId, 'abcdef1');
});

test('getStatus retries transient failures and validates ids', async () => {
  let n = 0;
  const hf = createHiggsfieldClient({
    retryDelayMs: 1,
    http: { get: async (url) => { n += 1; if (n < 3) throw httpError(503); return { data: { status: 'completed', video: { url: 'https://v/x.mp4' } }, url }; } },
  });
  assert.deepEqual(await hf.getStatus('abc-123456'), { status: 'completed', videoUrl: 'https://v/x.mp4', error: null });
  assert.equal(n, 3);
  await assert.rejects(hf.getStatus('../../etc'), { code: 'bad_request_id' });
});

test('getStatus treats completed-without-video as failed and maps auth errors', async () => {
  const hf = createHiggsfieldClient({ http: { get: async () => ({ data: { status: 'completed' } }) } });
  assert.equal((await hf.getStatus('abc-123456')).status, 'failed');
  const hf2 = createHiggsfieldClient({ http: { get: async () => { throw httpError(401); } } });
  await assert.rejects(hf2.getStatus('abc-123456'), { code: 'auth', retryable: false });
});
