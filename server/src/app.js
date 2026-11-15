import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';
import { config as defaultConfig, missingConfig } from './config.js';
import { HttpError } from './errors.js';
import { createHiggsfieldClient, createMockHiggsfieldClient } from './higgsfield.js';
import { requireUser } from './middleware/auth.js';
import { createDrafter } from './draft.js';
import { createGenerationService } from './generationService.js';
import { filmsRouter } from './routes/films.js';
import { generationLimiter, generationsRouter } from './routes/generations.js';

/**
 * Build the Express app. Dependencies can be injected for tests.
 */
export function createApp({ config = defaultConfig, supabase, higgsfield, draftBrief } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  let supabaseClient = supabase;
  const getSupabase = () => {
    if (!supabaseClient) {
      if (!config.supabase.url || !config.supabase.serviceRoleKey) {
        throw new HttpError(503, 'The server is not configured yet.', 'not_configured');
      }
      supabaseClient = createClient(config.supabase.url, config.supabase.serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    return supabaseClient;
  };

  const hf =
    higgsfield ||
    (config.higgsfield.mock
      ? createMockHiggsfieldClient()
      : createHiggsfieldClient({ baseUrl: config.higgsfield.baseUrl, credential: config.higgsfield.credential }));

  app.use(helmet());
  app.use(
    cors({
      origin: config.clientOrigins.length ? config.clientOrigins : false,
      methods: ['GET', 'POST', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type'],
    }),
  );
  app.use(express.json({ limit: '32kb' }));
  app.use(
    '/api',
    rateLimit({ windowMs: 60_000, limit: 240, standardHeaders: 'draft-7', legacyHeaders: false }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mock: config.higgsfield.mock, aiDrafts: !!config.anthropic?.apiKey });
  });

  // Refuse generation routes cleanly when secrets are missing.
  app.use('/api', (req, _res, next) => {
    if (!supabase && !higgsfield && !config.higgsfield.mock && !config.higgsfield.credential) {
      return next(new HttpError(503, 'Video generation is not configured on this server.', 'not_configured'));
    }
    next();
  });

  const service = createGenerationService({ getSupabase, higgsfield: hf, config });
  const drafter = draftBrief || createDrafter({ apiKey: config.anthropic?.apiKey, model: config.anthropic?.model });
  const auth = requireUser(getSupabase);
  const limiter = generationLimiter(); // shared: solo and film generations count together

  app.use('/api', generationsRouter({ getSupabase, higgsfield: hf, config, requireUser: auth, service, limiter }));
  app.use('/api', filmsRouter({ getSupabase, config, requireUser: auth, service, draftBrief: drafter, limiter }));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.', 'not_found')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') err = new HttpError(400, 'Invalid JSON body.', 'invalid_input');
    if (err?.type === 'entity.too.large') err = new HttpError(413, 'Request body too large.', 'invalid_input');
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    console.error('[server] unexpected error:', err);
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong. Please try again.' } });
  });

  return app;
}

const missing = missingConfig();
if (missing.length && process.env.NODE_ENV !== 'test') {
  console.warn(`[convoy] Missing environment variables: ${missing.join(', ')}`);
}

export default createApp();
