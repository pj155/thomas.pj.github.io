process.env.NODE_ENV = 'test';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFakeSupabase } from './fakeSupabase.js';

const { createApp } = await import('../src/app.js');
const { contributionText, createDrafter, stitchBrief } = await import('../src/draft.js');

const ADA = { id: '11111111-1111-4111-8111-111111111111' };
const BOB = { id: '22222222-2222-4222-8222-222222222222' };
const CY = { id: '33333333-3333-4333-8333-333333333333' };
const FILM = 'ffffffff-0000-4000-8000-000000000001';
const DM_FILM = 'ffffffff-0000-4000-8000-000000000002';
const now = () => new Date().toISOString();

const config = {
  clientOrigins: [],
  supabase: {},
  higgsfield: { textToVideoModel: 't2v/model', imageToVideoModel: 'i2v/model', mock: false, webhookSecret: '' },
  publicApiUrl: '',
  generationTimeoutMs: 20 * 60_000,
  maxActiveGenerationsPerUser: 2,
};

async function start({ draftBrief } = {}) {
  const supabase = createFakeSupabase({
    users: { ada: ADA, bob: BOB, cy: CY },
    tables: {
      profiles: [{ id: ADA.id, username: 'ada' }, { id: BOB.id, username: 'bob' }, { id: CY.id, username: 'cy' }],
      messages: [
        { id: 'msg-1', sender_id: BOB.id, room_id: 'kitchen', content: 'My grandmother rolled couscous by hand on the roof in Fès.', card_data: null, created_at: now() },
      ],
      films: [
        { id: FILM, room_id: 'kitchen', created_by: ADA.id, title: 'Sunday kitchens', brief: '', style_tags: ['Golden hour'], duration: 10, aspect_ratio: '16:9', created_at: now() },
        { id: DM_FILM, room_id: `dm:${ADA.id}:${BOB.id}`, created_by: ADA.id, title: 'Ours', brief: 'Two friends share bread at a harbour wall at dawn.', style_tags: [], duration: 5, aspect_ratio: '16:9', created_at: now() },
      ],
      film_contributions: [
        { id: 'c1', film_id: FILM, author_id: ADA.id, content: 'Soda bread cooling on a windowsill in Connemara', source_message_id: null, created_at: '2026-01-01T00:00:01Z' },
        { id: 'c2', film_id: FILM, author_id: ADA.id, content: null, source_message_id: 'msg-1', created_at: '2026-01-01T00:00:02Z' },
      ],
    },
  });
  const seen = { draft: [], submit: [] };
  let status = { status: 'in_progress', videoUrl: null, error: null };
  const higgsfield = {
    submit: async (a) => { seen.submit.push(a); return { requestId: `req_${seen.submit.length}abcdef`, status: 'queued' }; },
    getStatus: async () => status,
    cancel: async () => {},
  };
  const drafter = draftBrief || (async (args) => { seen.draft.push(args); return { brief: 'Bread cools on a sill while hands roll couscous on a rooftop.', source: 'ai' }; });
  const app = createApp({ config, supabase, higgsfield, draftBrief: drafter });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token = 'ada', body) => {
    const res = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  };
  return { call, seen, supabase, setStatus: (s) => { status = s; }, close: () => new Promise((r) => server.close(r)) };
}

test('drafts a brief from notes and pulled-in messages, credited to who said them', async () => {
  const t = await start();
  try {
    const r = await t.call('POST', `/api/films/${FILM}/draft`, 'bob');
    assert.equal(r.status, 200);
    assert.equal(r.json.source, 'ai');
    assert.match(r.json.film.brief, /couscous/);
    assert.equal(r.json.film.brief_updated_by, BOB.id);
    const [args] = t.seen.draft;
    assert.equal(args.title, 'Sunday kitchens');
    assert.deepEqual(args.contributions.map((c) => c.who), ['ada', 'bob']); // the message is credited to bob, who wrote it
    assert.equal(args.contributions[1].source.content.includes('couscous'), true);
  } finally { await t.close(); }
});

test('a film with no material or no brief cannot be drafted or filmed', async () => {
  const t = await start();
  try {
    t.supabase.db.film_contributions.length = 0;
    assert.equal((await t.call('POST', `/api/films/${FILM}/draft`)).json.error.code, 'no_material');
    assert.equal((await t.call('POST', `/api/films/${FILM}/generate`)).json.error.code, 'no_brief');
    assert.equal(t.seen.submit.length, 0);
  } finally { await t.close(); }
});

test('private films are invisible to people outside the conversation', async () => {
  const t = await start();
  try {
    assert.equal((await t.call('POST', `/api/films/${DM_FILM}/draft`, 'cy')).status, 404);
    assert.equal((await t.call('POST', `/api/films/${DM_FILM}/generate`, 'cy')).status, 404);
    const made = await t.call('POST', `/api/films/${DM_FILM}/generate`, 'ada');
    assert.equal(made.status, 202);
    const id = made.json.generation.id;
    assert.equal((await t.call('GET', `/api/generations/${id}`, 'bob')).status, 200); // the other participant can follow it
    assert.equal((await t.call('GET', `/api/generations/${id}`, 'cy')).status, 404);
    assert.equal((await t.call('POST', `/api/generations/${id}/cancel`, 'bob')).status, 403);
  } finally { await t.close(); }
});

test('filming uses the shared brief, runs once at a time, and lands in the room with credits', async () => {
  const t = await start();
  try {
    await t.call('POST', `/api/films/${FILM}/draft`);
    const made = await t.call('POST', `/api/films/${FILM}/generate`, 'bob');
    assert.equal(made.status, 202);
    assert.equal(made.json.generation.film_id, FILM);
    assert.match(t.seen.submit[0].input.prompt, /couscous.*Golden hour/);
    assert.equal(t.seen.submit[0].input.duration, 10);

    assert.equal((await t.call('POST', `/api/films/${FILM}/generate`, 'ada')).json.error.code, 'already_running');

    const row = t.supabase.db.media_generations[0];
    t.setStatus({ status: 'completed', videoUrl: 'https://cdn.example/film.mp4', error: null });
    row.updated_at = new Date(Date.now() - 10_000).toISOString();
    const polled = await t.call('GET', `/api/generations/${made.json.generation.id}`, 'ada'); // anyone in the room can poll
    assert.equal(polled.json.generation.status, 'completed');

    const posted = t.supabase.db.messages.filter((m) => m.card_data?.type === 'video');
    assert.equal(posted.length, 1);
    assert.equal(posted[0].room_id, 'kitchen');
    assert.equal(posted[0].sender_id, BOB.id);
    assert.equal(posted[0].card_data.video_url, 'https://cdn.example/film.mp4');
    assert.deepEqual(posted[0].card_data.credits.sort(), ['ada', 'bob']);

    // Polling again must not announce it twice.
    row.updated_at = new Date(Date.now() - 10_000).toISOString();
    await t.call('GET', `/api/generations/${made.json.generation.id}`, 'bob');
    assert.equal(t.supabase.db.messages.filter((m) => m.card_data?.type === 'video').length, 1);
  } finally { await t.close(); }
});

test('contribution text and stitched fallback', () => {
  assert.equal(contributionText({ content: '  a   note ' }), 'a note');
  const card = { source: { content: 'From my aunt:', card_data: { type: 'recipe', title: 'Chicha morada', origin: 'Peru', detail: 'Purple corn', body: 'Simmer an hour.' } } };
  assert.equal(contributionText(card), 'From my aunt: Chicha morada (Peru) — Purple corn — Simmer an hour.');
  assert.equal(stitchBrief({ title: 'Kitchens', items: [{ text: 'Bread cooling.' }, { text: 'Couscous on a roof' }] }), 'Kitchens. Bread cooling. Couscous on a roof.');
  assert.ok(stitchBrief({ title: 'T', items: [{ text: 'x'.repeat(3000) }] }).length <= 1000);
});

test('drafter falls back to stitching without a key, on errors and on refusals', async () => {
  const input = { title: 'Kitchens', duration: 5, contributions: [{ who: 'ada', content: 'Bread cooling on a sill' }] };
  assert.equal((await createDrafter({})(input)).source, 'stitched');

  const failing = { beta: { messages: { create: async () => { throw new Error('boom'); } } } };
  assert.deepEqual(await createDrafter({ client: failing, model: 'm' })(input), { brief: 'Kitchens. Bread cooling on a sill.', source: 'stitched' });

  const refusing = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  assert.equal((await createDrafter({ client: refusing, model: 'm' })(input)).source, 'stitched');

  let request;
  const working = { beta: { messages: { create: async (req) => { request = req; return { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '"A loaf of soda bread steams on a stone windowsill at dawn."' }] }; } } } };
  const out = await createDrafter({ client: working, model: 'claude-opus-5-5' })(input);
  assert.deepEqual(out, { brief: 'A loaf of soda bread steams on a stone windowsill at dawn.', source: 'ai' });
  assert.equal(request.model, 'claude-opus-5-5');
  assert.match(request.messages[0].content, /1\. From ada: Bread cooling on a sill/);
});
