import {
  SignupSchema,
  SignupRequestSchema,
  IdentifierLoginSchema,
  ProfileUpdateSchema,
  OnboardingStatusSchema,
  UserResponseSchema,
  ROLES,
  POLICY_VERSION,
} from '@tcg/shared';
import type { Role } from '@tcg/shared';

import type { createAuthClient, createSecretClient } from '../db/client.js';
import { isLocalEnvironment, verifyTurnstile } from '../lib/turnstile.js';
import type { TurnstileEnv } from '../lib/turnstile.js';
import { validate } from '../lib/validation.js';
import {
  countAdminUsers,
  claimAdminBootstrap,
  releaseAdminBootstrap,
  insertUser,
  deleteUserRow,
  insertConsent,
  findUserById,
  resolveUserByIdentifier,
  findUserByUsername,
  updateUser,
  findUserConsents,
  anonymizeUser,
} from './repository.js';

const LAST_ADMIN_ERROR = 'Promote another admin before deleting this account';
const GENERIC_SIGNUP_ERROR = 'Failed to create account';

export async function checkOnboarding(supabase: ReturnType<typeof createSecretClient>) {
  const { count, error } = await countAdminUsers(supabase);
  if (error || count === null) {
    return { data: null, error: 'Failed to verify platform state', meta: null };
  }
  return {
    data: OnboardingStatusSchema.parse({ hasAdmin: count > 0 }),
    error: null,
    meta: null,
  };
}

export async function createFirstAdmin(
  supabase: ReturnType<typeof createSecretClient>,
  body: unknown,
) {
  const { count, error: countError } = await countAdminUsers(supabase);
  if (countError || count === null) {
    return { data: null, error: 'Failed to verify platform state', meta: null };
  }
  if (count > 0) return { data: null, error: 'Admin already exists', meta: null };

  const result = validate(SignupSchema, body);
  if (!result.success) {
    return { data: null, error: result.error, meta: null };
  }

  // Atomically consume the one-time bootstrap before creating the Auth user.
  const claim = await claimAdminBootstrap(supabase);
  if (claim.error) return { data: null, error: 'Failed to verify platform state', meta: null };
  if (!claim.claimed) return { data: null, error: 'Admin already exists', meta: null };

  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email: result.data.email,
    password: result.data.password,
    email_confirm: true,
    user_metadata: { username: result.data.username },
  });

  if (authError || !authData.user) {
    await releaseAdminBootstrap(supabase);
    return { data: null, error: authError?.message ?? 'Failed to create user', meta: null };
  }

  const userId = authData.user.id;

  const { error: insertError } = await insertUser(supabase, {
    id: userId,
    email: result.data.email,
    username: result.data.username,
    role: ROLES[2],
  });

  if (insertError) {
    await supabase.auth.admin.deleteUser(userId);
    await releaseAdminBootstrap(supabase);
    return {
      data: null,
      error: `Failed to create user profile: ${insertError.message}`,
      meta: null,
    };
  }

  const { error: consentError } = await insertConsent(supabase, {
    user_id: userId,
    policy_version: POLICY_VERSION,
  });

  if (consentError) {
    await deleteUserRow(supabase, userId);
    await supabase.auth.admin.deleteUser(userId);
    await releaseAdminBootstrap(supabase);
    return { data: null, error: `Failed to record consent: ${consentError.message}`, meta: null };
  }

  const { data: userRecord } = await findUserById(supabase, userId);
  return {
    data: userRecord ? UserResponseSchema.parse(userRecord) : null,
    error: null,
    meta: null,
  };
}

export async function signup(
  supabase: ReturnType<typeof createSecretClient>,
  env: TurnstileEnv | undefined,
  body: unknown,
  remoteIp?: string,
) {
  const parsed = validate(SignupRequestSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  if (!isLocalEnvironment(env)) {
    const captcha = await verifyTurnstile(env, parsed.data.turnstile_token, remoteIp);
    if (!captcha.ok) return { data: null, error: captcha.error ?? 'Captcha failed', meta: null };
  }

  const { data: existing, error: lookupError } = await findUserByUsername(
    supabase,
    parsed.data.username,
  );
  if (lookupError) return { data: null, error: GENERIC_SIGNUP_ERROR, meta: null };
  if (existing) return { data: null, error: 'Username already taken', meta: null };

  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: false,
    user_metadata: { username: parsed.data.username },
  });

  if (authError || !authData.user) {
    return { data: null, error: authError?.message ?? GENERIC_SIGNUP_ERROR, meta: null };
  }

  const userId = authData.user.id;

  const { error: insertError } = await insertUser(supabase, {
    id: userId,
    email: parsed.data.email,
    username: parsed.data.username,
    role: ROLES[0],
  });

  if (insertError) {
    await supabase.auth.admin.deleteUser(userId);
    return { data: null, error: GENERIC_SIGNUP_ERROR, meta: null };
  }

  const { error: consentError } = await insertConsent(supabase, {
    user_id: userId,
    policy_version: POLICY_VERSION,
  });

  if (consentError) {
    await deleteUserRow(supabase, userId);
    await supabase.auth.admin.deleteUser(userId);
    return { data: null, error: GENERIC_SIGNUP_ERROR, meta: null };
  }

  return { data: { id: userId, username: parsed.data.username }, error: null, meta: null };
}

export async function loginWithIdentifier(
  supabase: ReturnType<typeof createSecretClient>,
  authClient: ReturnType<typeof createAuthClient>,
  body: unknown,
) {
  const parsed = validate(IdentifierLoginSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  let email = parsed.data.identifier;
  if (!email.includes('@')) {
    const { data, error } = await resolveUserByIdentifier(supabase, email);
    if (error || !data) return { data: null, error: 'Invalid credentials', meta: null };
    email = data.email;
  }

  const { data, error } = await authClient.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error || !data.session) {
    return { data: null, error: 'Invalid credentials', meta: null };
  }

  const { data: userRecord } = await findUserById(supabase, data.session.user.id);
  if (!userRecord || userRecord.deleted_at) {
    return { data: null, error: 'Account not found', meta: null };
  }
  if (userRecord.banned_at) return { data: null, error: 'Account is banned', meta: null };
  if (userRecord.suspended_at) return { data: null, error: 'Account is suspended', meta: null };

  return {
    data: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    },
    error: null,
    meta: null,
  };
}

export async function getProfile(supabase: ReturnType<typeof createSecretClient>, userId: string) {
  const { data: userRecord, error } = await findUserById(supabase, userId);
  if (error) return { data: null, error: 'Failed to load profile', meta: null };
  if (!userRecord) return { data: null, error: 'User not found', meta: null };
  return { data: UserResponseSchema.parse(userRecord), error: null, meta: null };
}

export async function updateProfile(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  body: unknown,
) {
  const result = validate(ProfileUpdateSchema, body);
  if (!result.success) {
    return { data: null, error: result.error, meta: null };
  }

  const updateData: Record<string, string> = { updated_at: new Date().toISOString() };
  if (result.data.username) {
    const { data: existing, error: lookupError } = await findUserByUsername(
      supabase,
      result.data.username,
      userId,
    );
    if (lookupError) return { data: null, error: 'Failed to update profile', meta: null };
    if (existing) return { data: null, error: 'Username already taken', meta: null };
    updateData.username = result.data.username;
  }

  const { error: updateError } = await updateUser(supabase, userId, updateData);
  if (updateError) return { data: null, error: 'Failed to update profile', meta: null };

  const { data: userRecord } = await findUserById(supabase, userId);
  return {
    data: userRecord ? UserResponseSchema.parse(userRecord) : null,
    error: null,
    meta: null,
  };
}

export async function suspendAccount(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
) {
  const { error } = await updateUser(supabase, userId, {
    suspended_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  if (error) return { data: null, error: 'Failed to suspend account', meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function exportUserData(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
) {
  const { data: userRecord } = await findUserById(supabase, userId);
  const { data: consents } = await findUserConsents(supabase, userId);

  // Data owned by the user across domains. Each query is scoped by the user id.
  const [events, participations, memberships, reports, notifications] = await Promise.all([
    supabase.from('events').select('*').eq('created_by_user_id', userId),
    supabase.from('event_participants').select('*').eq('user_id', userId),
    supabase.from('store_memberships').select('*').eq('user_id', userId),
    supabase.from('reports').select('*').eq('reporter_id', userId),
    supabase.from('notifications').select('*').eq('user_id', userId),
  ]);

  return {
    data: {
      profile: userRecord,
      consents,
      events: events.data ?? [],
      participations: participations.data ?? [],
      store_memberships: memberships.data ?? [],
      reports: reports.data ?? [],
      notifications: notifications.data ?? [],
    },
    error: null,
    meta: null,
  };
}

async function performDeletion(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  role: Role | undefined,
) {
  if (role === ROLES[2]) {
    const { count, error } = await countAdminUsers(supabase);
    if (error || count === null) {
      return { data: null, error: 'Failed to verify admin state', meta: null };
    }
    if (count <= 1) return { data: null, error: LAST_ADMIN_ERROR, meta: null };
  }

  // Anonymize first: if deleting the Auth identity fails, the profile is
  // already soft-deleted and the middleware blocks the account.
  const { data: deletedUsers, error: anonymizeError } = await anonymizeUser(
    supabase,
    userId,
    `deleted-${userId.slice(0, 8)}@deleted.local`,
    `deleted_${userId.slice(0, 8)}`,
  );

  if (anonymizeError || !deletedUsers || deletedUsers.length === 0) {
    return { data: null, error: 'Failed to anonymize profile', meta: null };
  }

  const { error: deleteError } = await supabase.auth.admin.deleteUser(userId);
  if (deleteError) return { data: null, error: 'Failed to delete account', meta: null };

  return { data: { success: true }, error: null, meta: null };
}

export async function deleteAccount(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  userRole: Role,
) {
  return performDeletion(supabase, userId, userRole);
}

export async function adminDeleteAccount(
  supabase: ReturnType<typeof createSecretClient>,
  targetId: string,
) {
  const { data: target } = await findUserById(supabase, targetId);
  if (!target) return { data: null, error: 'User not found', meta: null };
  return performDeletion(supabase, targetId, target.role as Role);
}
