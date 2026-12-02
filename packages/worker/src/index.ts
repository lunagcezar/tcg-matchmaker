import { sentry } from '@sentry/hono/cloudflare';
import { Hono } from 'hono';
import { cors } from 'hono/cors';

import { authRouter } from './auth/index.js';
import { eventRouter } from './events/index.js';
import { geocodeRouter } from './geocoding/index.js';
import { verifyTurnstile } from './lib/turnstile.js';
import { dbClientMiddleware } from './middleware/db.js';
import { createLogger } from './middleware/logger.js';
import type { LogLevel } from './middleware/logger.js';
import { rateLimitMiddleware } from './middleware/rate-limit.js';
import { createSentryTransport } from './middleware/sentry.js';
import { reportRouter, adminRouter } from './moderation/index.js';
import { notificationRouter, pushSubscriptionRouter } from './notifications/index.js';
import { storeRouter } from './stores/index.js';
import { tcgRouter, formatRouter } from './tcgs/index.js';
import { tournamentRouter, bracketMatchRouter } from './tournaments/index.js';
import type { Bindings, Variables } from './types/hono.js';

const LOCAL_ORIGINS = ['http://localhost:9000', 'http://localhost:1420', 'http://localhost:5173'];

function originAllowed(origin: string, env: Bindings): string | undefined {
  if (!origin) return undefined;
  if (LOCAL_ORIGINS.includes(origin)) return origin;

  const configured = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(origin)) return origin;

  try {
    const url = new URL(origin);
    // Cloudflare Pages preview/production deployments live on *.pages.dev.
    if (url.protocol === 'https:' && url.hostname.endsWith('.pages.dev')) return origin;
  } catch {
    return undefined;
  }
  return undefined;
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

app.use(
  '*',
  sentry(app, (env) =>
    env.SENTRY_DSN ? { dsn: env.SENTRY_DSN, shouldHandleError: () => false } : { dsn: '' },
  ),
);

app.use('*', (c, next) => {
  const middleware = cors({
    origin: (origin) => originAllowed(origin, c.env),
    credentials: true,
  });
  return middleware(c, next);
});

app.use('*', dbClientMiddleware);

app.get('/health', (c) => c.json({ status: 'ok' }));

app.route('/api/auth', authRouter);
app.route('/api/tcgs', tcgRouter);
app.route('/api/formats', formatRouter);
app.route('/api/stores', storeRouter);
app.route('/api/events', eventRouter);
app.route('/api/tournaments', tournamentRouter);
app.route('/api/bracket-matches', bracketMatchRouter);
app.route('/api/geocode', geocodeRouter);
app.route('/api/reports', reportRouter);
app.route('/api/admin', adminRouter);
app.route('/api/notifications', notificationRouter);
app.route('/api/push-subscriptions', pushSubscriptionRouter);

// Turnstile verification (used by forms that need a fresh token check)
app.post('/api/verify-turnstile', rateLimitMiddleware('turnstile', 10, 900), async (c) => {
  const { token } = (await c.req.json().catch(() => ({}))) as { token?: string };
  if (!token) return c.json({ data: null, error: 'Token required', meta: null }, 400);

  const verification = await verifyTurnstile(
    c.env,
    token,
    c.req.header('CF-Connecting-IP') ?? undefined,
  );
  if (!verification.ok) {
    return c.json({ data: { success: false }, error: verification.error ?? null, meta: null }, 400);
  }
  return c.json({ data: { success: true }, error: null, meta: null });
});

app.notFound((c) => c.json({ data: null, error: 'Not found', meta: null }, 404));

app.onError((err, c) => {
  const level = ((c.env.LOG_LEVEL as LogLevel | undefined) ?? 'info') satisfies LogLevel;
  const logger = createLogger({ level, sentry: createSentryTransport() });
  logger.critical('Unhandled error', { error: err, path: c.req.path, method: c.req.method });
  return c.json({ data: null, error: 'Internal server error', meta: null }, 500);
});

export default app;
export type AppType = typeof app;
