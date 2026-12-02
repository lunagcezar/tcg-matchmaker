import { Hono } from 'hono';

import { createAuthClient } from '../db/client.js';
import { badRequest, notFound, result, serverError } from '../lib/responses.js';
import type { AuthUser } from '../middleware/auth.js';
import { authMiddleware } from '../middleware/auth.js';
import { rateLimitMiddleware } from '../middleware/rate-limit.js';
import type { Bindings } from '../types/hono.js';
import {
  checkOnboarding,
  createFirstAdmin,
  signup,
  loginWithIdentifier,
  getProfile,
  updateProfile,
  suspendAccount,
  exportUserData,
  deleteAccount,
} from './service.js';

const authRouter = new Hono<{ Bindings: Bindings; Variables: { user: AuthUser } }>();

authRouter.get('/onboarding', async (c) => {
  return result(c, await checkOnboarding(c.var.db));
});

authRouter.post('/onboarding', rateLimitMiddleware('onboarding', 3, 3600), async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const svcResult = await createFirstAdmin(c.var.db, body);
  if (svcResult.error) return badRequest(c, svcResult.error);
  return result(c, svcResult, 201);
});

authRouter.post('/signup', rateLimitMiddleware('signup', 3, 3600), async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const svcResult = await signup(
    c.var.db,
    c.env,
    body,
    c.req.header('CF-Connecting-IP') ?? undefined,
  );
  if (svcResult.error) {
    return badRequest(c, svcResult.error);
  }
  return result(c, svcResult, 201);
});

authRouter.post('/login', rateLimitMiddleware('login', 10, 900), async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const authClient = createAuthClient(c.env.SUPABASE_URL, c.env.SUPABASE_PUBLISHABLE_KEY);
  const svcResult = await loginWithIdentifier(c.var.db, authClient, body);
  if (svcResult.error) return badRequest(c, svcResult.error);
  return result(c, svcResult);
});

authRouter.get('/me', authMiddleware, async (c) => {
  const svcResult = await getProfile(c.var.db, c.var.user.id);
  if (!svcResult.data) return notFound(c, svcResult.error ?? 'Profile not found');
  return result(c, svcResult);
});

authRouter.patch('/profile', authMiddleware, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const svcResult = await updateProfile(c.var.db, c.var.user.id, body);
  if (svcResult.error) {
    return result(c, svcResult, svcResult.error === 'Username already taken' ? 409 : 400);
  }
  return result(c, svcResult);
});

authRouter.post('/suspend', authMiddleware, async (c) => {
  const svcResult = await suspendAccount(c.var.db, c.var.user.id);
  if (svcResult.error) return serverError(c, svcResult.error);
  return result(c, svcResult);
});

authRouter.post('/export', authMiddleware, async (c) => {
  return result(c, await exportUserData(c.var.db, c.var.user.id));
});

authRouter.delete(
  '/account',
  authMiddleware,
  rateLimitMiddleware('account_delete', 5, 900),
  async (c) => {
    const svcResult = await deleteAccount(c.var.db, c.var.user.id, c.var.user.role);
    if (svcResult.error) return badRequest(c, svcResult.error);
    return result(c, svcResult);
  },
);

export { authRouter };
