import type { createSecretClient } from '../db/client.js';

export async function findEventsPaginated(
  supabase: ReturnType<typeof createSecretClient>,
  options: {
    cursor: { scheduled_at: string; id: string } | null;
    limit: number;
    type?: string;
    status?: string;
    tcgId?: string;
  },
) {
  let query = supabase.from('events').select('*').is('deleted_at', null);

  // Public discovery hides unfinished and cancelled events unless a specific
  // status is requested by the caller.
  if (options.status) {
    query = query.eq('status', options.status);
  } else {
    query = query.not('status', 'in', '(draft,cancelled)');
  }

  if (options.cursor) {
    query = query.or(
      `scheduled_at.gt.${options.cursor.scheduled_at},and(scheduled_at.eq.${options.cursor.scheduled_at},id.gt.${options.cursor.id})`,
    );
  }

  if (options.type) query = query.eq('type', options.type);
  if (options.tcgId) query = query.eq('tcg_id', options.tcgId);

  const { data, error } = await query
    .order('scheduled_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(options.limit);

  return { data: data ?? [], error: error?.message ?? null };
}

export async function findEventById(supabase: ReturnType<typeof createSecretClient>, id: string) {
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single();
  return { data, error: error?.message ?? null };
}

export async function countEventParticipants(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { count, error } = await supabase
    .from('event_participants')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId)
    .neq('status', 'declined');

  if (error) return { count: null, error: error.message };
  return { count: count ?? 0, error: null };
}

export async function countConfirmedParticipants(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { count, error } = await supabase
    .from('event_participants')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId)
    .in('status', ['confirmed', 'checked_in']);

  if (error) return { count: null, error: error.message };
  return { count: count ?? 0, error: null };
}

export async function insertEvent(
  supabase: ReturnType<typeof createSecretClient>,
  input: Record<string, unknown>,
) {
  const { data, error } = await supabase.from('events').insert(input).select().single();
  return { data, error };
}

export async function updateEvent(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  input: Record<string, unknown>,
) {
  const { data, error } = await supabase
    .from('events')
    .update(input)
    .eq('id', id)
    .is('deleted_at', null)
    .select()
    .single();
  return { data, error };
}

export async function findEventOwner(supabase: ReturnType<typeof createSecretClient>, id: string) {
  const { data, error } = await supabase
    .from('events')
    .select('id, type, status, created_by_user_id, organizer_user_id, organizer_store_id')
    .eq('id', id)
    .is('deleted_at', null)
    .single();
  return { data, error: error?.message ?? null };
}

export async function findEventParticipants(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { data, error } = await supabase
    .from('event_participants')
    .select('*, users(username)')
    .eq('event_id', eventId)
    .order('created_at');
  if (error) return { data: [], error: error.message };
  return {
    data: (data ?? []).map((p: Record<string, unknown>) => ({
      ...p,
      username: (p.users as Record<string, unknown> | undefined)?.username ?? null,
      users: undefined,
    })),
    error: null,
  };
}

export async function findEventForJoin(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
) {
  const { data, error } = await supabase
    .from('events')
    .select('id, type, status, max_participants, created_by_user_id')
    .eq('id', id)
    .is('deleted_at', null)
    .single();
  return { data, error: error?.message ?? null };
}

export async function findExistingParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  userId: string,
) {
  const { data, error } = await supabase
    .from('event_participants')
    .select('id, status')
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function reserveEventParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  userId: string,
  role: string,
) {
  const { data, error } = await supabase.rpc('reserve_event_participant', {
    p_event_id: eventId,
    p_user_id: userId,
    p_role: role,
  });
  if (error) return { data: null, error: error.message };

  const payload = data as {
    ok: boolean;
    reason?: string;
    participant?: Record<string, unknown>;
  } | null;
  if (!payload) return { data: null, error: 'Failed to reserve participant slot' };
  if (!payload.ok) return { data: null, reason: payload.reason ?? 'failed' };
  return { data: payload.participant ?? null, error: null };
}

export async function findParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  userId: string,
) {
  const { data, error } = await supabase
    .from('event_participants')
    .select('id, status, event_id')
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function updateParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  input: Record<string, unknown>,
  expectedStatus?: string,
) {
  let query = supabase.from('event_participants').update(input).eq('id', id);
  if (expectedStatus) query = query.eq('status', expectedStatus);
  const { data, error } = await query.select().maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function findStoreForOrganizer(
  supabase: ReturnType<typeof createSecretClient>,
  storeId: string,
) {
  const { data, error } = await supabase
    .from('game_stores')
    .select('id, status')
    .eq('id', storeId)
    .is('deleted_at', null)
    .single();
  return { data, error: error?.message ?? null };
}

export async function findStoreRoleForUser(
  supabase: ReturnType<typeof createSecretClient>,
  storeId: string,
  userId: string,
) {
  const { data, error } = await supabase
    .from('store_memberships')
    .select('role')
    .eq('store_id', storeId)
    .eq('user_id', userId)
    .maybeSingle();
  return { data, error: error?.message ?? null };
}
