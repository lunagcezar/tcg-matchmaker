import {
  GeocodeQuerySchema,
  GeocodeResponseSchema,
  GeocodeResultSchema,
  ReverseGeocodeQuerySchema,
} from '@tcg/shared';
import type { GeocodeResponse, GeocodeResult } from '@tcg/shared';
import { Hono } from 'hono';

import { badRequest, ok, serverError } from '../lib/responses.js';
import { validate } from '../lib/validation.js';
import { rateLimitMiddleware } from '../middleware/rate-limit.js';
import type { Bindings } from '../types/hono.js';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const CACHE_TTL = 86400; // 24 hours
const FETCH_TIMEOUT_MS = 8000;

const geocodeRouter = new Hono<{ Bindings: Bindings }>();

function readCache<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Corrupted cache entry: behave as a miss instead of failing the request.
    return null;
  }
}

async function nominatim(path: string, env: Bindings) {
  return fetch(`${NOMINATIM_BASE}${path}`, {
    headers: { 'User-Agent': env.NOMINATIM_USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

geocodeRouter.get('/search', rateLimitMiddleware('geocode', 30, 60), async (c) => {
  const validation = validate(GeocodeQuerySchema, { q: c.req.query('q') });
  if (!validation.success) return badRequest(c, validation.error);

  const q = validation.data.q;
  const cacheKey = `geocode:search:${q.trim().toLowerCase()}`;
  const cached = readCache<GeocodeResponse>(await c.env.GEOCODING_KV.get(cacheKey));
  if (cached) return ok(c, cached, { cached: true });

  let res: Response;
  try {
    res = await nominatim(
      `/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(q)}`,
      c.env,
    );
  } catch {
    return serverError(c, 'Geocoding service unavailable');
  }
  if (!res.ok) return serverError(c, 'Geocoding service unavailable');

  let data: GeocodeResponse;
  try {
    data = GeocodeResponseSchema.parse(await res.json());
  } catch {
    return serverError(c, 'Invalid geocoding response');
  }

  await c.env.GEOCODING_KV.put(cacheKey, JSON.stringify(data), { expirationTtl: CACHE_TTL });
  return ok(c, data);
});

geocodeRouter.get('/reverse', rateLimitMiddleware('geocode_reverse', 30, 60), async (c) => {
  const validation = validate(ReverseGeocodeQuerySchema, {
    lat: c.req.query('lat'),
    lng: c.req.query('lng'),
  });
  if (!validation.success) return badRequest(c, validation.error);

  const { lat, lng } = validation.data;
  const cacheKey = `geocode:reverse:${lat.toFixed(5)},${lng.toFixed(5)}`;

  const cached = readCache<GeocodeResult>(await c.env.GEOCODING_KV.get(cacheKey));
  if (cached) return ok(c, cached, { cached: true });

  let res: Response;
  try {
    res = await nominatim(`/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1`, c.env);
  } catch {
    return serverError(c, 'Geocoding service unavailable');
  }
  if (!res.ok) return serverError(c, 'Geocoding service unavailable');

  let data: GeocodeResult;
  try {
    data = GeocodeResultSchema.parse(await res.json());
  } catch {
    return serverError(c, 'Invalid geocoding response');
  }

  await c.env.GEOCODING_KV.put(cacheKey, JSON.stringify(data), { expirationTtl: CACHE_TTL });
  return ok(c, data);
});

export { geocodeRouter };
