import {
  CreateEventSchema,
  UpdateEventSchema,
  EventSchema,
  EventParticipantSchema,
  ReportMatchSchema,
  WalkoverSchema,
  ROLES,
  MIN_TOURNAMENT_PLAYERS,
  SUPPORTED_BRACKET_TYPES,
} from '@tcg/shared';
import type { Role } from '@tcg/shared';

import type { createSecretClient } from '../db/client.js';
import { resolveOrganizer } from '../events/service.js';
import { validate } from '../lib/validation.js';
import {
  generateSingleElimination,
  generateRoundRobin,
  UNSUPPORTED_BRACKET_MESSAGE,
} from './bracket-generators.js';
import {
  insertEvent,
  findTournaments,
  findTournamentById,
  findTournamentForUpdate,
  updateEvent,
  findEventParticipants,
  countCheckedInParticipants,
  reserveTournamentParticipant,
  updateParticipantByEvent,
  findAllMatchesByEvent,
  findMatchContext,
  updateMatch,
  findBracketRoundsCount,
} from './repository.js';

function orgGuard(uid: string, role: Role, creatorId: string) {
  return uid === creatorId || role === ROLES[2];
}

function isParticipant(match: Record<string, unknown>, userId: string) {
  return match.player1_id === userId || match.player2_id === userId;
}

export async function createTournament(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  body: unknown,
) {
  const parsed = validate(CreateEventSchema, body);
  if (!parsed.success) {
    return { data: null, error: parsed.error, meta: null };
  }

  const { organizer, error: organizerError } = await resolveOrganizer(
    supabase,
    user.id,
    parsed.data.organizer_store_id,
  );
  if (organizerError || !organizer) {
    return { data: null, error: organizerError ?? 'Invalid organizer', meta: null };
  }

  const isStoreTournament = organizer.organizer_store_id != null;
  const hasRole = user.role === ROLES[1] || user.role === ROLES[2];
  if (!isStoreTournament && !hasRole) {
    return {
      data: null,
      error: 'Only organizers and admins can create tournaments',
      meta: null,
    };
  }

  const { data, error } = await insertEvent(supabase, {
    ...(parsed.data as Record<string, unknown>),
    ...organizer,
    type: 'tournament',
    created_by_user_id: user.id,
    status: 'draft',
  });

  if (error || !data) {
    return { data: null, error: error?.message ?? 'Failed to create tournament', meta: null };
  }
  return { data: EventSchema.parse(data), error: null, meta: null };
}

export async function listTournaments(
  supabase: ReturnType<typeof createSecretClient>,
  status?: string,
) {
  const { data, error } = await findTournaments(supabase, status);
  if (error) return { data: null, error: 'Failed to load tournaments', meta: null };
  return { data, error: null, meta: null };
}

export async function getTournament(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  viewer?: { id: string; role: Role } | null,
) {
  const { data, error } = await findTournamentById(supabase, id);
  if (error || !data) return { data: null, error: 'Tournament not found', meta: null };

  if (
    data.status === 'draft' &&
    viewer?.role !== ROLES[2] &&
    viewer?.id !== data.created_by_user_id
  ) {
    return { data: null, error: 'Tournament not found', meta: null };
  }

  const { count, error: countError } = await countCheckedInParticipants(supabase, id);
  return {
    data: { ...EventSchema.parse(data), participant_count: countError ? 0 : (count ?? 0) },
    error: null,
    meta: null,
  };
}

export async function updateTournament(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  tournamentId: string,
  body: unknown,
) {
  const { data: existing, error: existingError } = await findTournamentForUpdate(
    supabase,
    tournamentId,
  );
  if (existingError || !existing) return { data: null, error: 'Tournament not found', meta: null };
  if (!orgGuard(user.id, user.role, existing.created_by_user_id)) {
    return { data: null, error: 'Forbidden', meta: null };
  }

  const parsed = validate(UpdateEventSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  if (
    parsed.data.bracket_type !== undefined &&
    existing.status !== 'draft' &&
    existing.status !== 'open'
  ) {
    return {
      data: null,
      error: 'The bracket type cannot change after the tournament starts',
      meta: null,
    };
  }

  const { data, error } = await updateEvent(supabase, tournamentId, {
    ...(parsed.data as Record<string, unknown>),
    updated_at: new Date().toISOString(),
  });
  if (error || !data) {
    return { data: null, error: error ?? 'Failed to update tournament', meta: null };
  }
  return { data: EventSchema.parse(data), error: null, meta: null };
}

export async function publishTournament(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  tournamentId: string,
) {
  const { data: existing, error: existingError } = await findTournamentForUpdate(
    supabase,
    tournamentId,
  );
  if (existingError || !existing) return { data: null, error: 'Tournament not found', meta: null };
  if (!orgGuard(user.id, user.role, existing.created_by_user_id)) {
    return { data: null, error: 'Forbidden', meta: null };
  }
  if (existing.status !== 'draft') {
    return { data: null, error: 'Tournament must be in draft status', meta: null };
  }

  const { data, error } = await updateEvent(
    supabase,
    tournamentId,
    { status: 'open', updated_at: new Date().toISOString() },
    'draft',
  );
  if (error) return { data: null, error, meta: null };
  if (!data) return { data: null, error: 'Tournament must be in draft status', meta: null };
  return { data: EventSchema.parse(data), error: null, meta: null };
}

export async function cancelTournament(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  tournamentId: string,
) {
  const { data: existing, error: existingError } = await findTournamentForUpdate(
    supabase,
    tournamentId,
  );
  if (existingError || !existing) return { data: null, error: 'Tournament not found', meta: null };
  if (!orgGuard(user.id, user.role, existing.created_by_user_id)) {
    return { data: null, error: 'Forbidden', meta: null };
  }

  const { error } = await updateEvent(supabase, tournamentId, {
    status: 'cancelled',
    updated_at: new Date().toISOString(),
  });
  if (error) return { data: null, error, meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function registerForTournament(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  tournamentId: string,
) {
  const { data: event, error } = await findTournamentById(supabase, tournamentId);
  if (error || !event || event.status !== 'open') {
    return { data: null, error: 'Tournament is not open for registration', meta: null };
  }

  const reservation = await reserveTournamentParticipant(supabase, event.id, userId);
  if (reservation.error) return { data: null, error: reservation.error, meta: null };
  if (!reservation.data) {
    const reason = (reservation as { reason?: string }).reason;
    const message =
      reason === 'full'
        ? 'Tournament is full'
        : reason === 'already_joined'
          ? 'Already registered'
          : 'Failed to register';
    return { data: null, error: message, meta: null };
  }

  return { data: EventParticipantSchema.parse(reservation.data), error: null, meta: null };
}

export async function checkInParticipant(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  tournamentId: string,
  participantUserId: string,
) {
  const { data: existing, error: existingError } = await findTournamentForUpdate(
    supabase,
    tournamentId,
  );
  if (existingError || !existing) return { data: null, error: 'Tournament not found', meta: null };
  if (!orgGuard(user.id, user.role, existing.created_by_user_id)) {
    return { data: null, error: 'Forbidden', meta: null };
  }
  if (existing.status !== 'open') {
    return {
      data: null,
      error: 'Check-in is only available while the tournament is open',
      meta: null,
    };
  }

  let result = await updateParticipantByEvent(
    supabase,
    tournamentId,
    participantUserId,
    { status: 'checked_in' },
    'pending',
  );
  if (!result.data) {
    result = await updateParticipantByEvent(
      supabase,
      tournamentId,
      participantUserId,
      { status: 'checked_in' },
      'confirmed',
    );
  }
  if (result.error) return { data: null, error: result.error, meta: null };
  if (!result.data) return { data: null, error: 'Participant not found', meta: null };
  return { data: EventParticipantSchema.parse(result.data), error: null, meta: null };
}

export async function startTournament(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  tournamentId: string,
) {
  const { data: existing, error: existingError } = await findTournamentForUpdate(
    supabase,
    tournamentId,
  );
  if (existingError || !existing) return { data: null, error: 'Tournament not found', meta: null };
  if (!orgGuard(user.id, user.role, existing.created_by_user_id)) {
    return { data: null, error: 'Forbidden', meta: null };
  }
  if (existing.status !== 'open') {
    return { data: null, error: 'Tournament must be open to start', meta: null };
  }

  const bracketType = existing.bracket_type || 'single_elimination';
  if (!(SUPPORTED_BRACKET_TYPES as readonly string[]).includes(bracketType)) {
    return { data: null, error: UNSUPPORTED_BRACKET_MESSAGE, meta: null };
  }

  const { count: roundsAlready, error: roundsError } = await findBracketRoundsCount(
    supabase,
    tournamentId,
  );
  if (roundsError) return { data: null, error: roundsError, meta: null };
  if ((roundsAlready ?? 0) > 0) {
    return { data: null, error: 'Tournament bracket already generated', meta: null };
  }

  const { data: participants, error: participantsError } = await findEventParticipants(
    supabase,
    tournamentId,
  );
  if (participantsError) return { data: null, error: participantsError, meta: null };
  const playerIds = participants
    .filter((participant: { status: string }) => participant.status === 'checked_in')
    .map((participant: { user_id: string }) => participant.user_id);

  if (playerIds.length < MIN_TOURNAMENT_PLAYERS) {
    return {
      data: null,
      error: `At least ${MIN_TOURNAMENT_PLAYERS} checked-in players are required to start`,
      meta: null,
    };
  }

  // Conditional transition claims the tournament; concurrent requests fail here.
  const { data: claimed, error: claimError } = await updateEvent(
    supabase,
    tournamentId,
    { status: 'in_progress', updated_at: new Date().toISOString() },
    'open',
  );
  if (claimError) return { data: null, error: claimError, meta: null };
  if (!claimed) return { data: null, error: 'Tournament must be open to start', meta: null };

  try {
    if (bracketType === 'round_robin') {
      await generateRoundRobin(supabase, tournamentId, playerIds);
    } else {
      await generateSingleElimination(supabase, tournamentId, playerIds);
    }
  } catch (error) {
    await updateEvent(supabase, tournamentId, {
      status: 'open',
      updated_at: new Date().toISOString(),
    });
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to generate bracket',
      meta: null,
    };
  }

  return { data: EventSchema.parse(claimed), error: null, meta: null };
}

export async function getBracket(
  supabase: ReturnType<typeof createSecretClient>,
  tournamentId: string,
) {
  const { data: event, error } = await findTournamentById(supabase, tournamentId);
  if (error || !event) return { data: null, error: 'Tournament not found', meta: null };
  const result = await findAllMatchesByEvent(supabase, tournamentId);
  if (result.error) return { data: null, error: result.error, meta: null };
  return { data: { rounds: result.rounds, matches: result.matches }, error: null, meta: null };
}

async function advanceWinner(
  supabase: ReturnType<typeof createSecretClient>,
  match: Record<string, unknown>,
  winnerId: string,
) {
  const nextMatchId = match.next_match_id as string | null;
  if (!nextMatchId) return;

  const slot = match.next_match_player_slot === 1 ? 'player1_id' : 'player2_id';
  const { match: nextMatch } = await findMatchContext(supabase, nextMatchId);
  if (nextMatch && nextMatch[slot] && nextMatch[slot] !== winnerId) {
    return; // Never overwrite an already decided slot.
  }
  await updateMatch(supabase, nextMatchId, { [slot]: winnerId });
}

async function finalizeTournament(
  supabase: ReturnType<typeof createSecretClient>,
  tournamentId: string,
  match: Record<string, unknown>,
  winnerId: string,
) {
  const loserId = match.player1_id === winnerId ? match.player2_id : match.player1_id;
  await updateParticipantByEvent(supabase, tournamentId, winnerId, { placement: 1 });
  if (typeof loserId === 'string') {
    await updateParticipantByEvent(supabase, tournamentId, loserId, { placement: 2 });
  }
  await updateEvent(supabase, tournamentId, {
    status: 'completed',
    updated_at: new Date().toISOString(),
  });
}

export async function reportMatchResult(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  matchId: string,
  body: unknown,
) {
  if (!matchId) return { data: null, error: 'Match ID required', meta: null };

  const { match, event, error: contextError } = await findMatchContext(supabase, matchId);
  if (contextError || !match || !event) return { data: null, error: 'Match not found', meta: null };

  const canReport =
    event.created_by_user_id === user.id || user.role === ROLES[2] || isParticipant(match, user.id);
  if (!canReport) return { data: null, error: 'Forbidden', meta: null };

  if (!match.player1_id || !match.player2_id) {
    return { data: null, error: 'Both players must be defined before reporting', meta: null };
  }
  if (match.status === 'completed' || match.status === 'walkover') {
    return { data: null, error: 'Match is already completed', meta: null };
  }

  const parsed = validate(ReportMatchSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  const { winner_id: winnerId, score_player1: score1, score_player2: score2 } = parsed.data;

  if (winnerId !== match.player1_id && winnerId !== match.player2_id) {
    return { data: null, error: 'Winner must be one of the match players', meta: null };
  }
  if (score1 != null && score2 != null) {
    const expectedWinner = score1 > score2 ? match.player1_id : match.player2_id;
    if (expectedWinner !== winnerId) {
      return { data: null, error: 'Score does not match the reported winner', meta: null };
    }
  }

  const { data: updated, error } = await updateMatch(
    supabase,
    matchId,
    {
      winner_id: winnerId,
      score_player1: score1 ?? null,
      score_player2: score2 ?? null,
      status: 'completed',
      updated_at: new Date().toISOString(),
    },
    ['pending', 'in_progress'],
  );
  if (error) return { data: null, error, meta: null };
  if (!updated) return { data: null, error: 'Match is already completed', meta: null };

  await advanceWinner(supabase, match, winnerId);

  if (!match.next_match_id) {
    await finalizeTournament(supabase, event.id, match, winnerId);
  }

  return { data: updated, error: null, meta: null };
}

export async function walkoverMatch(
  supabase: ReturnType<typeof createSecretClient>,
  user: { id: string; role: Role },
  matchId: string,
  body: unknown,
) {
  if (!matchId) return { data: null, error: 'Match ID required', meta: null };

  const { match, event, error: contextError } = await findMatchContext(supabase, matchId);
  if (contextError || !match || !event) return { data: null, error: 'Match not found', meta: null };

  if (!orgGuard(user.id, user.role, event.created_by_user_id)) {
    return { data: null, error: 'Forbidden', meta: null };
  }
  if (match.status === 'completed' || match.status === 'walkover') {
    return { data: null, error: 'Match is already completed', meta: null };
  }

  const parsed = validate(WalkoverSchema, body ?? {});
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  const winnerId = parsed.data.winner_id;
  if (winnerId && winnerId !== match.player1_id && winnerId !== match.player2_id) {
    return { data: null, error: 'Winner must be one of the match players', meta: null };
  }

  const { data: updated, error } = await updateMatch(
    supabase,
    matchId,
    {
      winner_id: winnerId ?? null,
      status: 'walkover',
      updated_at: new Date().toISOString(),
    },
    ['pending', 'in_progress'],
  );
  if (error) return { data: null, error, meta: null };
  if (!updated) return { data: null, error: 'Match is already completed', meta: null };

  if (winnerId) {
    await advanceWinner(supabase, match, winnerId);
    if (!match.next_match_id) {
      await finalizeTournament(supabase, event.id, match, winnerId);
    }
  }

  return { data: updated, error: null, meta: null };
}
