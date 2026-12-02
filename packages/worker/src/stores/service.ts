import {
  CreateStoreSchema,
  UpdateStoreSchema,
  AddStoreMemberSchema,
  TransferStoreOwnershipSchema,
  StoreSchema,
  StoreMembershipSchema,
  StoreCursorSchema,
  STORE_MEMBERSHIP_ROLES,
  STORE_ROLE_MANAGER,
  STORE_ROLE_OWNER,
  STORE_ROLE_STAFF,
  ROLES,
} from '@tcg/shared';
import type { StoreMembershipRole } from '@tcg/shared';

import type { createSecretClient } from '../db/client.js';
import { validate } from '../lib/validation.js';
import type { AuthUser } from '../middleware/auth.js';
import {
  findStoresPaginated,
  findStoreById,
  insertStore,
  updateStore,
  deleteStoreById,
  findStoreMembership,
  findStoreMembers,
  insertStoreMembership,
  deleteStoreMembership,
  updateStoreMembershipRole,
  transferStoreOwnership,
} from './repository.js';

const MANAGING_ROLES: StoreMembershipRole[] = [STORE_ROLE_OWNER, STORE_ROLE_MANAGER];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
}

function encodeCursor(name: string, id: string): string {
  return btoa(JSON.stringify({ name, id }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeCursor(raw: string): { name: string; id: string } | null {
  try {
    const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const parsed = StoreCursorSchema.safeParse(JSON.parse(atob(padded)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function listStores(
  supabase: ReturnType<typeof createSecretClient>,
  rawLimit: string | undefined,
  rawCursor: string | undefined,
) {
  const parsedLimit = Number.parseInt(rawLimit ?? '50', 10);
  const limit = Number.isNaN(parsedLimit) ? 50 : Math.min(Math.max(parsedLimit, 1), 100);

  let cursor: { name: string; id: string } | null = null;
  if (rawCursor) {
    cursor = decodeCursor(rawCursor);
    if (!cursor) return { data: null, error: 'Invalid cursor', meta: null };
  }

  const rows = await findStoresPaginated(supabase, { cursor, limit: limit + 1 });
  const hasMore = rows.length > limit;
  if (hasMore) rows.pop();

  const last = rows[rows.length - 1] as { name: string; id: string } | undefined;
  const nextCursor = hasMore && last ? encodeCursor(last.name, last.id) : null;

  return {
    data: rows,
    error: null,
    meta: { next_cursor: nextCursor, has_more: hasMore },
  };
}

async function viewerRoleFor(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  viewer?: AuthUser | null,
): Promise<string | null> {
  if (!viewer) return null;
  if (viewer.role === ROLES[2]) return ROLES[2];
  const membership = await findStoreMembership(supabase, id, viewer.id);
  return membership?.role ?? null;
}

export async function getStore(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  viewer?: AuthUser | null,
) {
  const data = await findStoreById(supabase, id);
  if (!data) return { data: null, error: 'Store not found', meta: null };

  const viewerRole = await viewerRoleFor(supabase, id, viewer);

  // Suspended stores stay hidden from the public detail endpoint.
  if (data.status === 'suspended' && viewer?.role !== ROLES[2] && viewerRole === null) {
    return { data: null, error: 'Store not found', meta: null };
  }

  return {
    data: { ...StoreSchema.parse(data), viewer_role: viewerRole },
    error: null,
    meta: null,
  };
}

export async function createStore(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  body: unknown,
) {
  const parsed = validate(CreateStoreSchema, body);
  if (!parsed.success) {
    return { data: null, error: parsed.error, meta: null };
  }

  const { data: store, error: insertError } = await insertStore(supabase, {
    ...(parsed.data as Record<string, unknown>),
    slug: slugify(parsed.data.name),
    created_by_user_id: userId,
  });

  if (insertError || !store) {
    return { data: null, error: insertError?.message ?? 'Failed to create store', meta: null };
  }

  const { error: memberError } = await insertStoreMembership(supabase, {
    store_id: store.id,
    user_id: userId,
    role: STORE_ROLE_OWNER,
  });

  if (memberError) {
    await supabase.from('game_stores').delete().eq('id', store.id);
    return { data: null, error: 'Failed to create store membership', meta: null };
  }

  return { data: StoreSchema.parse(store), error: null, meta: null };
}

async function requireManagingRole(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
) {
  if (user.role === ROLES[2]) return { ok: true as const, role: ROLES[2] };

  const store = await findStoreById(supabase, storeId);
  if (!store) return { ok: false as const, error: 'Store not found' };
  if (store.status !== 'active') return { ok: false as const, error: 'Store is suspended' };

  const membership = await findStoreMembership(supabase, storeId, user.id);
  if (!membership || !MANAGING_ROLES.includes(membership.role)) {
    return { ok: false as const, error: 'Forbidden' };
  }
  return { ok: true as const, role: membership.role };
}

export async function updateStoreById(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
  body: unknown,
) {
  const access = await requireManagingRole(supabase, user, storeId);
  if (!access.ok) return { data: null, error: access.error, meta: null };

  const parsed = validate(UpdateStoreSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  const { data, error } = await updateStore(supabase, storeId, {
    ...(parsed.data as Record<string, unknown>),
    updated_at: new Date().toISOString(),
  });
  if (error || !data) return { data: null, error: 'Store not found', meta: null };
  return { data: StoreSchema.parse(data), error: null, meta: null };
}

export async function removeStore(supabase: ReturnType<typeof createSecretClient>, id: string) {
  const { data, error } = await deleteStoreById(supabase, id);
  if (error || !data) return { data: null, error: 'Store not found', meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function verifyStore(supabase: ReturnType<typeof createSecretClient>, id: string) {
  const { data, error } = await updateStore(supabase, id, {
    is_verified: true,
    updated_at: new Date().toISOString(),
  });
  if (error || !data) return { data: null, error: 'Store not found', meta: null };
  return { data: StoreSchema.parse(data), error: null, meta: null };
}

export async function suspendStore(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  reason: string | undefined,
) {
  const { data, error } = await updateStore(supabase, id, {
    status: 'suspended',
    suspended_at: new Date().toISOString(),
    suspension_reason: reason ?? null,
    updated_at: new Date().toISOString(),
  });
  if (error || !data) return { data: null, error: 'Store not found', meta: null };
  return { data: StoreSchema.parse(data), error: null, meta: null };
}

export async function getMembers(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
) {
  if (user.role !== ROLES[2]) {
    const membership = await findStoreMembership(supabase, storeId, user.id);
    if (!membership) return { data: null, error: 'Forbidden', meta: null };
  }
  const data = await findStoreMembers(supabase, storeId);
  return { data, error: null, meta: null };
}

export async function addMember(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
  body: unknown,
) {
  const access = await requireManagingRole(supabase, user, storeId);
  if (!access.ok) return { data: null, error: access.error, meta: null };

  const parsed = validate(AddStoreMemberSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  const targetRole = (parsed.data.role ?? STORE_ROLE_STAFF) as StoreMembershipRole;
  if (targetRole === STORE_ROLE_OWNER) {
    return {
      data: null,
      error: 'Use the ownership transfer endpoint to assign an owner',
      meta: null,
    };
  }

  // Owner manages managers and staff; manager manages staff only.
  if (access.role === STORE_ROLE_MANAGER && targetRole !== STORE_ROLE_STAFF) {
    return { data: null, error: 'Forbidden', meta: null };
  }

  const { data, error } = await insertStoreMembership(supabase, {
    store_id: storeId,
    user_id: parsed.data.user_id,
    role: targetRole,
  });
  if (error || !data) {
    return { data: null, error: error?.message ?? 'Failed to add member', meta: null };
  }
  return { data: StoreMembershipSchema.parse(data), error: null, meta: null };
}

export async function removeMember(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
  memberUserId: string,
) {
  const access = await requireManagingRole(supabase, user, storeId);
  if (!access.ok) return { data: null, error: access.error, meta: null };

  const target = await findStoreMembership(supabase, storeId, memberUserId);
  if (!target) return { data: null, error: 'Member not found', meta: null };

  if (target.role === STORE_ROLE_OWNER) {
    return {
      data: null,
      error: 'Transfer the ownership before removing the current owner',
      meta: null,
    };
  }

  // Manager can only remove staff, never another manager.
  if (access.role === STORE_ROLE_MANAGER && target.role !== STORE_ROLE_STAFF) {
    return { data: null, error: 'Forbidden', meta: null };
  }

  const { error } = await deleteStoreMembership(supabase, storeId, memberUserId);
  if (error) return { data: null, error: error.message, meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function changeMemberRole(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
  memberUserId: string,
  role: string,
) {
  const membership = await findStoreMembership(supabase, storeId, user.id);
  if (user.role !== ROLES[2] && membership?.role !== STORE_ROLE_OWNER) {
    return { data: null, error: 'Forbidden', meta: null };
  }
  if (role === STORE_ROLE_OWNER) {
    return {
      data: null,
      error: 'Use the ownership transfer endpoint to assign an owner',
      meta: null,
    };
  }
  if (!(STORE_MEMBERSHIP_ROLES as readonly string[]).includes(role)) {
    return { data: null, error: 'Invalid role', meta: null };
  }

  const { data, error } = await updateStoreMembershipRole(supabase, storeId, memberUserId, role);
  if (error || !data) return { data: null, error: 'Member not found', meta: null };
  return { data: StoreMembershipSchema.parse(data), error: null, meta: null };
}

export async function transferOwnership(
  supabase: ReturnType<typeof createSecretClient>,
  user: AuthUser,
  storeId: string,
  body: unknown,
) {
  const parsed = validate(TransferStoreOwnershipSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  if (user.role !== ROLES[2]) {
    const membership = await findStoreMembership(supabase, storeId, user.id);
    if (membership?.role !== STORE_ROLE_OWNER) {
      return { data: null, error: 'Forbidden', meta: null };
    }
  }

  if (parsed.data.user_id === user.id) {
    return { data: null, error: 'You already own this store', meta: null };
  }

  const target = await findStoreMembership(supabase, storeId, parsed.data.user_id);
  if (!target) {
    return {
      data: null,
      error: 'Add the user as a member before transferring ownership',
      meta: null,
    };
  }

  const currentOwner = await findStoreMembership(supabase, storeId, user.id);
  if (!currentOwner) return { data: null, error: 'Current owner not found', meta: null };

  const { data, error } = await transferStoreOwnership(
    supabase,
    storeId,
    user.id,
    parsed.data.user_id,
  );
  if (error) return { data: null, error, meta: null };
  if (!data?.ok) return { data: null, error: data?.reason ?? 'Transfer failed', meta: null };

  return { data: { success: true }, error: null, meta: null };
}
