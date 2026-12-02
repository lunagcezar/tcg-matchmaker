import type { createSecretClient } from '../db/client.js';

export async function insertEvent(
  supabase: ReturnType<typeof createSecretClient>,
  input: Record<string, unknown>,
) {
  const { data, error } = await supabase.from('events').insert(input).select().single();
  return { data, error };
}

export async function findTournaments(
  supabase: ReturnType<typeof createSecretClient>,
  status?: string,
) {
  let query = supabase
    .from('events')
    .select('*')
    .eq('type', 'tournament')
    .is('deleted_at', null)
    .order('scheduled_at');

  if (status) query = query.eq('status', status);
  else query = query.not('status', 'in', '(draft,cancelled)');

  const { data, error } = await query;
  return { data: data ?? [], error: error?.message ?? null };
}

export async function findTournamentById(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
) {
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .eq('id', id)
    .eq('type', 'tournament')
    .is('deleted_at', null)
    .single();
  return { data, error: error?.message ?? null };
}

/** Always scoped to tournaments: tournament routes must never touch matches. */
export async function findTournamentForUpdate(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
) {
  const { data, error } = await supabase
    .from('events')
    .select(
      'id, type, status, created_by_user_id, organizer_user_id, organizer_store_id, bracket_type',
    )
    .eq('id', id)
    .eq('type', 'tournament')
    .is('deleted_at', null)
    .single();
  return { data, error: error?.message ?? null };
}

export async function updateEvent(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  input: Record<string, unknown>,
  expectedStatus?: string,
) {
  let query = supabase.from('events').update(input).eq('id', id).eq('type', 'tournament');
  if (expectedStatus) query = query.eq('status', expectedStatus);
  const { data, error } = await query.select().maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function findEventParticipants(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { data, error } = await supabase
    .from('event_participants')
    .select('user_id, status')
    .eq('event_id', eventId)
    .order('seed', { ascending: true });
  return { data: data ?? [], error: error?.message ?? null };
}

export async function countCheckedInParticipants(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { count, error } = await supabase
    .from('event_participants')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId)
    .eq('status', 'checked_in');
  if (error) return { count: null, error: error.message };
  return { count: count ?? 0, error: null };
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

export async function findExistingParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  userId: string,
) {
  const { data, error } = await supabase
    .from('event_participants')
    .select('id')
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function reserveTournamentParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  userId: string,
) {
  const { data, error } = await supabase.rpc('reserve_event_participant', {
    p_event_id: eventId,
    p_user_id: userId,
    p_role: 'participant',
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

export async function updateParticipantByEvent(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  userId: string,
  input: Record<string, unknown>,
  expectedStatus?: string,
) {
  let query = supabase
    .from('event_participants')
    .update(input)
    .eq('event_id', eventId)
    .eq('user_id', userId);
  if (expectedStatus) query = query.eq('status', expectedStatus);
  const { data, error } = await query.select().maybeSingle();
  return { data, error: error?.message ?? null };
}

async function findRoundsByEvent(supabase: ReturnType<typeof createSecretClient>, eventId: string) {
  const { data, error } = await supabase
    .from('bracket_rounds')
    .select('*')
    .eq('event_id', eventId)
    .order('round_number');
  return { data: data ?? [], error: error?.message ?? null };
}

export async function findAllMatchesByEvent(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { data: rounds, error: roundsError } = await findRoundsByEvent(supabase, eventId);
  if (roundsError) return { rounds: [], matches: [], error: roundsError };
  if (rounds.length === 0) return { rounds: [], matches: [], error: null };

  // One query for every round instead of N+1 queries.
  const roundIds = rounds.map((round: { id: string }) => round.id);
  const { data: matches } = await supabase
    .from('bracket_matches')
    .select('*')
    .in('round_id', roundIds)
    .order('id');

  return { rounds, matches: matches ?? [], error: null };
}

export async function findMatchById(
  supabase: ReturnType<typeof createSecretClient>,
  matchId: string,
) {
  const { data, error } = await supabase
    .from('bracket_matches')
    .select('*')
    .eq('id', matchId)
    .single();
  return { data, error: error?.message ?? null };
}

export async function findMatchContext(
  supabase: ReturnType<typeof createSecretClient>,
  matchId: string,
) {
  const { data: match, error } = await supabase
    .from('bracket_matches')
    .select('*')
    .eq('id', matchId)
    .single();
  if (error || !match)
    return { match: null, event: null, error: error?.message ?? 'Match not found' };

  const { data: round, error: roundError } = await supabase
    .from('bracket_rounds')
    .select('event_id')
    .eq('id', match.round_id)
    .single();
  if (roundError || !round) return { match: null, event: null, error: 'Round not found' };

  const { data: event, error: eventError } = await supabase
    .from('events')
    .select('id, type, status, created_by_user_id, bracket_type')
    .eq('id', round.event_id)
    .eq('type', 'tournament')
    .single();
  if (eventError || !event) return { match: null, event: null, error: 'Tournament not found' };

  return { match, event, error: null };
}

export async function updateMatch(
  supabase: ReturnType<typeof createSecretClient>,
  matchId: string,
  input: Record<string, unknown>,
  onlyIfStatusIn?: string[],
) {
  let query = supabase.from('bracket_matches').update(input).eq('id', matchId);
  if (onlyIfStatusIn) query = query.in('status', onlyIfStatusIn);
  const { data, error } = await query.select().maybeSingle();
  return { data, error: error?.message ?? null };
}

export async function findBracketRoundsCount(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { count, error } = await supabase
    .from('bracket_rounds')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId);
  if (error) return { count: null, error: error.message };
  return { count: count ?? 0, error: null };
}
