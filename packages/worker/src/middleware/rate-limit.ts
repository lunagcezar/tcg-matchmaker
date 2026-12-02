import type { Context, Next } from 'hono';

import { isLocalEnvironment } from '../lib/turnstile.js';

type KV = {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
};

/**
 * KV-backed rate limiter.
 *
 * Cloudflare KV does not provide atomic increments, so the counter is
 * best-effort under concurrency. The previous implementation silently disabled
 * protection when the binding was missing; it now fails closed outside local
 * development. Endpoints that need hard concurrency guarantees should use a
 * Durable Object or the Cloudflare Rate Limiting binding.
 */
export function rateLimitMiddleware(
  action: string,
  maxRequests: number,
  windowSeconds: number,
  userId?: string,
) {
  return async (c: Context, next: Next) => {
    if (isLocalEnvironment(c.env)) {
      await next();
      return;
    }

    const kv = c.env?.RATE_LIMIT_KV as KV | undefined;
    if (!kv) {
      return c.json({ data: null, error: 'Rate limiting is not configured', meta: null }, 503);
    }

    const ip = c.req.header('CF-Connecting-IP') ?? '127.0.0.1';
    const uid = userId ?? c.var?.user?.id;
    const discriminator = uid ? `${uid}:${ip}` : ip;
    const key = `ratelimit:${action}:${discriminator}`;

    const current = await kv.get(key);
    const count = current ? Number.parseInt(current, 10) : 0;

    if (Number.isFinite(count) && count >= maxRequests) {
      return c.json({ data: null, error: 'Too many requests. Try again later.', meta: null }, 429);
    }

    await kv.put(key, String((Number.isFinite(count) ? count : 0) + 1), {
      expirationTtl: windowSeconds,
    });
    await next();
  };
}
