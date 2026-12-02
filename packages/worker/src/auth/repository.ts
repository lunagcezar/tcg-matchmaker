import { ROLES } from '@tcg/shared';

import type { createSecretClient } from '../db/client.js';

export const ADMIN_BOOTSTRAP_KEY = 'admin_bootstrap';

export type AdminCount = { count: number | null; error: string | null };

export async function countAdminUsers(
  supabase: ReturnType<typeof createSecretClient>,
): Promise<AdminCount> {
  const { count, error } = await supabase
    .from('users')
    .select('id', { count: 'exact', head: true })
    .eq('role', ROLES[2])
    .is('deleted_at', null);

  if (error) return { count: null, error: error.message };
  return { count: count ?? 0, error: null };
}

/**
 * Atomically claims the one-time admin bootstrap. Returns `true` only for the
 * request that wins the insert; every concurrent or later request gets `false`.
 */
export async function claimAdminBootstrap(
  supabase: ReturnType<typeof createSecretClient>,
): Promise<{ claimed: boolean; error: string | null }> {
  const { error } = await supabase
    .from('platform_settings')
    .insert({ key: ADMIN_BOOTSTRAP_KEY, value: new Date().toISOString() });

  if (!error) return { claimed: true, error: null };
  // 23505 = unique_violation: another request already claimed the bootstrap.
  if ((error as { code?: string }).code === '23505') {
    return { claimed: false, error: null };
  }
  return { claimed: false, error: error.message };
}

export async function releaseAdminBootstrap(
  supabase: ReturnType<typeof createSecretClient>,
): Promise<void> {
  await supabase.from('platform_settings').delete().eq('key', ADMIN_BOOTSTRAP_KEY);
}

export async function insertUser(
  supabase: ReturnType<typeof createSecretClient>,
  input: Record<string, unknown>,
) {
  const { error } = await supabase.from('users').insert(input);
  return { error };
}

export async function deleteUserRow(supabase: ReturnType<typeof createSecretClient>, id: string) {
  const { error } = await supabase.from('users').delete().eq('id', id);
  return { error };
}

export async function insertConsent(
  supabase: ReturnType<typeof createSecretClient>,
  input: Record<string, unknown>,
) {
  const { error } = await supabase.from('consents').insert(input);
  return { error };
}

export async function findUserById(supabase: ReturnType<typeof createSecretClient>, id: string) {
  const { data, error } = await supabase.from('users').select('*').eq('id', id).single();
  return { data, error: error?.message ?? null };
}

export async function resolveUserByIdentifier(
  supabase: ReturnType<typeof createSecretClient>,
  identifier: string,
) {
  const { data, error } = await supabase
    .from('users')
    .select('id, email, username')
    .is('deleted_at', null)
    .or(`email.eq.${identifier},username.eq.${identifier}`)
    .maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function findUserByUsername(
  supabase: ReturnType<typeof createSecretClient>,
  username: string,
  excludeUserId?: string,
) {
  let query = supabase.from('users').select('id').eq('username', username);
  if (excludeUserId) query = query.neq('id', excludeUserId);
  const { data, error } = await query.maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function updateUser(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  input: Record<string, unknown>,
) {
  const { error } = await supabase.from('users').update(input).eq('id', id);
  return { error };
}

export async function findUserConsents(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
) {
  const { data, error } = await supabase.from('consents').select('*').eq('user_id', userId);
  return { data: data ?? [], error: error?.message ?? null };
}

export async function anonymizeUser(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  anonymizedEmail: string,
  anonymizedUsername: string,
) {
  const { data, error } = await supabase
    .from('users')
    .update({
      avatar_path: null,
      email: anonymizedEmail,
      username: anonymizedUsername,
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id');
  return { data, error };
}
