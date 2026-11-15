process.env.NODE_ENV = 'test';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFakeSupabase } from './fakeSupabase.js';

const { createApp } = await import('../src/app.js');
const { HiggsfieldError } = await import('../src/errors.js');

const USER = { id: '11111111-1111-4111-8111-111111111111' };
const OTHER = { id: '22222222-2222-4222-8222-222222222222' };

const baseConfig = {
  clientOrigins: [],
  supabase: {},
  higgsfield: { textToVideoModel: 't2v/model', imageToVideoModel: 'i2v/model', mock: false, webhookSecret: 'hook-secret' },
  publicApiUrl: 'https://convoy.example',
  generationTimeoutMs: 20 * 60_000,
  maxActiveGenerationsPerUser: 2,
};

async function start({ higgsfield, config = baseConfig } = {}) {
  const supabase = createFakeSupabase({
    users: { 'tok-user': USER, 'tok-other': OTHER },
    tables: { profiles: [{ id: USER.id }, { id: OTHER.id }], media_generations: [] },
  });
  const calls = { submit: [], status: [], cancel: [] };
  const hf = {
    submit: async (args) => { calls.submit.push(args); return { requestId: `req_${calls.submit.length}abcdef`, status: 'queued' }; },
    getStatus: async (id) => { calls.status.push(id); return { status: 'in_progress', videoUrl: null, error: null }; },
    cancel: async (id) => { calls.cancel.push(id); },
    ...higgsfield,
  };
  const app = createApp({ config, supabase, higgsfield: hf });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token = 'tok-user', body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  };
  return { call, calls, supabase, close: () => new Promise((r) => server.close(r)) };
}

const age = (row, ms) => { row.updated_at = new Date(Date.now() - ms).toISOString(); };

test('rejects unauthenticated and invalid requests', async () => {
  const t = await start();
  try {
    assert.equal((await t.call('POST', '/api/generations', { token: null, body: { prompt: 'x' } })).status, 401);
    assert.equal((await t.call('POST', '/api/generations', { token: 'nope', body: { prompt: 'hello there' } })).status, 401);
    const short = await t.call('POST', '/api/generations', { body: { prompt: 'a' } });
    assert.equal(short.status, 400);
    assert.equal(short.json.error.code, 'invalid_input');
    assert.equal((await t.call('POST', '/api/generations', { body: { prompt: 'a festival', duration: 7 } })).status, 400);
    assert.equal((await t.call('POST', '/api/generations', { body: { prompt: 'a festival', image_url: 'http://169.254.169.254/x' } })).status, 400);
    assert.equal(t.calls.submit.length, 0);
  } finally { await t.close(); }
});

test('submits, polls to completion and never leaks internal columns', async () => {
  let status = { status: 'in_progress', videoUrl: null, error: null };
  const t = await start({ higgsfield: { getStatus: async () => status } });
  try {
    const created = await t.call('POST', '/api/generations', {
      body: { prompt: 'Lantern festival on a river at dusk', style_tags: ['35mm film', 'golden hour'], duration: 10, aspect_ratio: '9:16' },
    });
    assert.equal(created.status, 202);
    const gen = created.json.generation;
    assert.equal(gen.status, 'queued');
    assert.equal(gen.request_id, undefined);
    assert.equal(gen.model, undefined);

    const sent = t.calls.submit[0];
    assert.equal(sent.model, 't2v/model');
    assert.match(sent.input.prompt, /Lantern festival.*35mm film, golden hour/);
    assert.equal(sent.input.duration, 10);
    assert.equal(sent.input.aspect_ratio, '9:16');
    assert.match(sent.webhookUrl, /^https:\/\/convoy\.example\/api\/webhooks\/higgsfield\?secret=hook-secret$/);

    const row = t.supabase.db.media_generations[0];
    age(row, 10_000);
    const p1 = await t.call('GET', `/api/generations/${gen.id}`);
    assert.equal(p1.json.generation.status, 'in_progress');

    status = { status: 'completed', videoUrl: 'https://cdn.example/clip.mp4', error: null };
    age(row, 10_000);
    const p2 = await t.call('GET', `/api/generations/${gen.id}`);
    assert.equal(p2.json.generation.status, 'completed');
    assert.equal(p2.json.generation.video_url, 'https://cdn.example/clip.mp4');

    // Final states are sticky.
    status = { status: 'failed', videoUrl: null, error: 'nope' };
    age(row, 10_000);
    const p3 = await t.call('GET', `/api/generations/${gen.id}`);
    assert.equal(p3.json.generation.status, 'completed');

    // Other users cannot see it.
    assert.equal((await t.call('GET', `/api/generations/${gen.id}`, { token: 'tok-other' })).status, 404);
    assert.equal((await t.call('GET', '/api/generations', { token: 'tok-other' })).json.generations.length, 0);
    assert.equal((await t.call('GET', '/api/generations')).json.generations.length, 1);
  } finally { await t.close(); }
});

test('uses the image-to-video model when a reference image is given', async () => {
  const t = await start();
  try {
    const r = await t.call('POST', '/api/generations', { body: { prompt: 'Slow pan across a woven textile', image_url: 'https://images.example/textile.jpg' } });
    assert.equal(r.status, 202);
    assert.equal(t.calls.submit[0].model, 'i2v/model');
    assert.equal(t.calls.submit[0].input.image_url, 'https://images.example/textile.jpg');
  } finally { await t.close(); }
});

test('transient upstream errors keep the job alive and flag it stale', async () => {
  const t = await start({
    higgsfield: { getStatus: async () => { throw new HiggsfieldError('down', { code: 'upstream', retryable: true }); } },
  });
  try {
    const { json } = await t.call('POST', '/api/generations', { body: { prompt: 'Harvest dance in the highlands' } });
    age(t.supabase.db.media_generations[0], 10_000);
    const p = await t.call('GET', `/api/generations/${json.generation.id}`);
    assert.equal(p.status, 200);
    assert.equal(p.json.stale, true);
    assert.equal(p.json.generation.status, 'queued');
  } finally { await t.close(); }
});

test('jobs that never finish time out', async () => {
  const t = await start();
  try {
    const { json } = await t.call('POST', '/api/generations', { body: { prompt: 'Harvest dance in the highlands' } });
    const row = t.supabase.db.media_generations[0];
    row.created_at = new Date(Date.now() - 21 * 60_000).toISOString();
    age(row, 10_000);
    const p = await t.call('GET', `/api/generations/${json.generation.id}`);
    assert.equal(p.json.generation.status, 'failed');
    assert.match(p.json.generation.error, /timed out/i);
  } finally { await t.close(); }
});

test('maps upstream failures and limits concurrent jobs', async () => {
  const failing = await start({
    higgsfield: { submit: async () => { throw new HiggsfieldError('bad key', { status: 401, code: 'auth' }); } },
  });
  try {
    const r = await failing.call('POST', '/api/generations', { body: { prompt: 'Harvest dance in the highlands' } });
    assert.equal(r.status, 502);
    assert.doesNotMatch(r.json.error.message, /key/i);
    assert.equal(failing.supabase.db.media_generations.length, 0);
  } finally { await failing.close(); }

  const t = await start();
  try {
    const body = { prompt: 'Harvest dance in the highlands' };
    assert.equal((await t.call('POST', '/api/generations', { body })).status, 202);
    assert.equal((await t.call('POST', '/api/generations', { body })).status, 202);
    const third = await t.call('POST', '/api/generations', { body });
    assert.equal(third.status, 429);
    assert.equal(third.json.error.code, 'too_many_active');
  } finally { await t.close(); }
});

test('cancel and webhook', async () => {
  let status = { status: 'in_progress', videoUrl: null, error: null };
  const t = await start({ higgsfield: { getStatus: async () => status } });
  try {
    const a = (await t.call('POST', '/api/generations', { body: { prompt: 'Harvest dance in the highlands' } })).json.generation;
    const b = (await t.call('POST', '/api/generations', { body: { prompt: 'Tea ceremony in a garden' } })).json.generation;

    const c = await t.call('POST', `/api/generations/${a.id}/cancel`);
    assert.equal(c.json.generation.status, 'canceled');
    assert.equal(t.calls.cancel.length, 1);

    const rowB = t.supabase.db.media_generations.find((r) => r.id === b.id);
    assert.equal((await t.call('POST', '/api/webhooks/higgsfield?secret=wrong', { token: null, body: { request_id: rowB.request_id } })).status, 401);
    status = { status: 'completed', videoUrl: 'https://cdn.example/b.mp4', error: null };
    // Payload claims are ignored; state is re-read from Higgsfield.
    const hook = await t.call('POST', '/api/webhooks/higgsfield?secret=hook-secret', {
      token: null,
      body: { request_id: rowB.request_id, status: 'completed', video: { url: 'https://evil.example/x.mp4' } },
    });
    assert.equal(hook.status, 200);
    assert.equal(rowB.status, 'completed');
    assert.equal(rowB.video_url, 'https://cdn.example/b.mp4');
  } finally { await t.close(); }
});
