import type { SupabaseClient } from '@supabase/supabase-js';

export type PlannedMatch = {
  id: string;
  round_number: number;
  player1_id: string | null;
  player2_id: string | null;
  winner_id: string | null;
  status: 'pending' | 'walkover';
  next_match_id: string | null;
  next_match_player_slot: number | null;
};

export type PlannedRound = {
  id: string;
  round_number: number;
  name: string;
  matches: PlannedMatch[];
};

export type IdFactory = () => string;

const defaultIdFactory: IdFactory = () => crypto.randomUUID();

function roundName(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinals';
  if (fromEnd === 2) return 'Quarterfinals';
  if (fromEnd === 3) return 'Round of 16';
  if (fromEnd === 4) return 'Round of 32';
  return `Round ${round}`;
}

/**
 * Builds a full single elimination bracket as a pure data structure.
 *
 * - The bracket size is the next power of two, so every round-1 match has at
 *   least one player when byes exist.
 * - Byes are placed as (player, null) pairs in round 1 and automatically
 *   advance their player to the next round (status `walkover`).
 * - Every match except the final points to `nextRound[floor(index / 2)]` and
 *   the slot is `(index % 2) + 1`.
 */
export function buildSingleEliminationBracket(
  playerIds: string[],
  idFactory: IdFactory = defaultIdFactory,
): PlannedRound[] {
  const n = playerIds.length;
  if (n < 2) return [];

  const totalRounds = Math.ceil(Math.log2(n));
  const size = 2 ** totalRounds;
  const byes = size - n;

  const rounds: PlannedRound[] = [];
  for (let round = 1; round <= totalRounds; round++) {
    rounds.push({
      id: idFactory(),
      round_number: round,
      name: roundName(round, totalRounds),
      matches: [],
    });
  }

  const matchCountForRound = (round: number) => size / 2 ** round;

  // Create every match node first so next-match links can be wired.
  for (let round = 1; round <= totalRounds; round++) {
    const count = matchCountForRound(round);
    for (let index = 0; index < count; index++) {
      rounds[round - 1].matches.push({
        id: idFactory(),
        round_number: round,
        player1_id: null,
        player2_id: null,
        winner_id: null,
        status: 'pending',
        next_match_id: null,
        next_match_player_slot: null,
      });
    }
  }

  // Wire each match to the next round: match `i` feeds match `floor(i / 2)`
  // in the slot `(i % 2) + 1`.
  for (let round = 1; round < totalRounds; round++) {
    const current = rounds[round - 1].matches;
    const next = rounds[round].matches;
    current.forEach((match, index) => {
      match.next_match_id = next[Math.floor(index / 2)]?.id ?? null;
      match.next_match_player_slot = (index % 2) + 1;
    });
  }

  // Seed round 1: byes first, then real pairs.
  const firstRound = rounds[0].matches;
  let playerCursor = 0;
  for (let index = 0; index < firstRound.length; index++) {
    const match = firstRound[index];
    if (index < byes) {
      match.player1_id = playerIds[playerCursor++] ?? null;
      match.player2_id = null;
    } else {
      match.player1_id = playerIds[playerCursor++] ?? null;
      match.player2_id = playerIds[playerCursor++] ?? null;
    }

    if (match.player1_id && !match.player2_id) {
      match.winner_id = match.player1_id;
      match.status = 'walkover';
    }
  }

  // Advance bye winners before later rounds are seeded. Because byes are
  // distributed one per round-1 match, no later slot is permanently empty.
  for (let round = 1; round < totalRounds; round++) {
    for (const match of rounds[round - 1].matches) {
      if (match.status !== 'walkover' || !match.winner_id || !match.next_match_id) continue;
      const nextRound = rounds[round];
      const target = nextRound.matches.find((candidate) => candidate.id === match.next_match_id);
      if (!target) continue;
      if (match.next_match_player_slot === 1) target.player1_id = match.winner_id;
      else target.player2_id = match.winner_id;
    }
  }

  return rounds;
}

/**
 * Builds a single round-robin schedule using the circle method.
 * Odd participant counts receive a bye each round (no match is created).
 */
export function buildRoundRobinBracket(
  playerIds: string[],
  idFactory: IdFactory = defaultIdFactory,
): PlannedRound[] {
  const n = playerIds.length;
  if (n < 2) return [];

  const hasBye = n % 2 !== 0;
  const slots: Array<string | null> = hasBye ? [...playerIds, null] : [...playerIds];
  const totalRounds = slots.length - 1;
  const half = slots.length / 2;

  const rounds: PlannedRound[] = [];
  for (let round = 1; round <= totalRounds; round++) {
    const matches: PlannedMatch[] = [];
    for (let index = 0; index < half; index++) {
      const player1 = slots[index];
      const player2 = slots[slots.length - 1 - index];
      if (!player1 || !player2) continue;
      matches.push({
        id: idFactory(),
        round_number: round,
        player1_id: player1,
        player2_id: player2,
        winner_id: null,
        status: 'pending',
        next_match_id: null,
        next_match_player_slot: null,
      });
    }
    rounds.push({ id: idFactory(), round_number: round, name: `Round ${round}`, matches });

    // Rotate all but the first slot.
    const fixed = slots[0];
    const rotating = slots.slice(1);
    rotating.unshift(rotating.pop() as string | null);
    slots.splice(0, slots.length, fixed, ...rotating);
  }

  return rounds;
}

async function persistBracket(
  supabase: SupabaseClient,
  tournamentId: string,
  rounds: PlannedRound[],
) {
  if (rounds.length === 0) return;

  const { error: roundsError } = await supabase.from('bracket_rounds').insert(
    rounds.map((round) => ({
      id: round.id,
      event_id: tournamentId,
      round_number: round.round_number,
      name: round.name,
    })),
  );
  if (roundsError) throw new Error(`Failed to create bracket rounds: ${roundsError.message}`);

  // Insert from the last round backwards so `next_match_id` always references
  // an already existing row (self-referencing foreign key).
  for (let roundIndex = rounds.length - 1; roundIndex >= 0; roundIndex--) {
    const round = rounds[roundIndex];
    if (round.matches.length === 0) continue;
    const { error } = await supabase.from('bracket_matches').insert(
      round.matches.map((match) => ({
        id: match.id,
        round_id: round.id,
        player1_id: match.player1_id,
        player2_id: match.player2_id,
        winner_id: match.winner_id,
        status: match.status,
        next_match_id: match.next_match_id,
        next_match_player_slot: match.next_match_player_slot,
      })),
    );
    if (error) throw new Error(`Failed to create bracket matches: ${error.message}`);
  }
}

export async function generateSingleElimination(
  supabase: SupabaseClient,
  tournamentId: string,
  playerIds: string[],
) {
  await persistBracket(supabase, tournamentId, buildSingleEliminationBracket(playerIds));
}

export async function generateRoundRobin(
  supabase: SupabaseClient,
  tournamentId: string,
  playerIds: string[],
) {
  await persistBracket(supabase, tournamentId, buildRoundRobinBracket(playerIds));
}

/**
 * Formats kept in the product enum but not yet implemented correctly.
 * They are blocked at tournament start instead of silently producing an
 * invalid bracket.
 */
export const UNSUPPORTED_BRACKET_MESSAGE =
  'This bracket format is not available yet. Use single elimination or round robin.';
