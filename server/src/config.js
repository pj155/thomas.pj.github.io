import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// One `.env` at the repository root serves both client and server.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(root, '.env') });

const env = process.env;
const trim = (v) => (typeof v === 'string' ? v.trim() : '');

function higgsfieldCredential() {
  const key = trim(env.HIGGSFIELD_API_KEY);
  const secret = trim(env.HIGGSFIELD_API_SECRET);
  if (!key) return '';
  if (key.includes(':') || !secret) return key;
  return `${key}:${secret}`;
}

// Extra model inputs merged into every Higgsfield request, e.g. {"resolution":"720p","generate_audio":true}.
function extraInput() {
  const raw = trim(env.HIGGSFIELD_EXTRA_INPUT);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    /* fall through */
  }
  console.warn('[convoy] HIGGSFIELD_EXTRA_INPUT is not a JSON object; ignoring it.');
  return {};
}

export const config = {
  port: Number(env.PORT) || 3001,
  clientOrigins: trim(env.CLIENT_ORIGIN)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  supabase: {
    url: trim(env.SUPABASE_URL) || trim(env.VITE_SUPABASE_URL),
    serviceRoleKey: trim(env.SUPABASE_SERVICE_ROLE_KEY),
  },
  higgsfield: {
    baseUrl: (trim(env.HIGGSFIELD_BASE_URL) || 'https://api.higgsfield.ai').replace(/\/+$/, ''),
    credential: higgsfieldCredential(),
    textToVideoModel: trim(env.HIGGSFIELD_T2V_MODEL) || 'kling-video/v3.0/std/text-to-video',
    extraInput: extraInput(),
    imageToVideoModel: trim(env.HIGGSFIELD_I2V_MODEL) || 'higgsfield-ai/dop/standard',
    mock: trim(env.HIGGSFIELD_MOCK).toLowerCase() === 'true',
    webhookSecret: trim(env.HIGGSFIELD_WEBHOOK_SECRET),
  },
  anthropic: {
    // Optional. With a key, Claude turns a room's contributions into a scene description.
    apiKey: trim(env.ANTHROPIC_API_KEY),
    model: trim(env.ANTHROPIC_MODEL) || 'claude-opus-5-5',
  },
  publicApiUrl: trim(env.PUBLIC_API_URL).replace(/\/+$/, ''),
  // A job that has not reached a final state after this long is marked failed.
  generationTimeoutMs: (Number(env.GENERATION_TIMEOUT_MINUTES) || 20) * 60_000,
  maxActiveGenerationsPerUser: Number(env.MAX_ACTIVE_GENERATIONS) || 2,
};

export function missingConfig() {
  const missing = [];
  if (!config.supabase.url) missing.push('VITE_SUPABASE_URL');
  if (!config.supabase.serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!config.higgsfield.credential && !config.higgsfield.mock) missing.push('HIGGSFIELD_API_KEY');
  return missing;
}
