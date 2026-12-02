import { describe, expect, it } from 'vitest';

import {
  buildRoundRobinBracket,
  buildSingleEliminationBracket,
  type PlannedRound,
} from '../bracket-generators.js';

function idFactory() {
  let n = 0;
  return () => `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
}

function allMatches(rounds: PlannedRound[]) {
  return rounds.flatMap((round) => round.matches);
}

function firstRoundPlayers(rounds: PlannedRound[]) {
  return rounds[0].matches.flatMap((match) =>
    [match.player1_id, match.player2_id].filter((id): id is string => Boolean(id)),
  );
}

describe('buildSingleEliminationBracket', () => {
  it('returns no rounds for fewer than two players', () => {
    expect(buildSingleEliminationBracket([])).toEqual([]);
    expect(buildSingleEliminationBracket(['a'])).toEqual([]);
  });

  it('wires a four-player bracket so both semifinals feed the final', () => {
    const rounds = buildSingleEliminationBracket(['a', 'b', 'c', 'd'], idFactory());
    expect(rounds).toHaveLength(2);

    const [semis, final] = rounds;
    expect(semis.matches).toHaveLength(2);
    expect(final.matches).toHaveLength(1);

    expect(semis.matches.every((match) => match.next_match_id === final.matches[0].id)).toBe(true);
    expect(semis.matches.map((match) => match.next_match_player_slot)).toEqual([1, 2]);
    expect(final.matches[0].next_match_id).toBeNull();
  });

  it('advances byes automatically and seeds every first-round match', () => {
    const players = ['a', 'b', 'c', 'd', 'e'];
    const rounds = buildSingleEliminationBracket(players, idFactory());

    // 5 players => bracket of 8: three byes in round 1.
    expect(rounds).toHaveLength(3);
    const round1Byes = rounds[0].matches.filter((match) => match.status === 'walkover');
    expect(round1Byes).toHaveLength(3);

    // Every round-1 match has at least one player, so no slot is permanently empty.
    for (const match of rounds[0].matches) {
      expect(Boolean(match.player1_id || match.player2_id)).toBe(true);
    }

    // Bye winners are already placed in the second round.
    const secondRoundPlayers = rounds[1].matches.flatMap((match) => [
      match.player1_id,
      match.player2_id,
    ]);
    expect(secondRoundPlayers.filter(Boolean).length).toBeGreaterThanOrEqual(3);
  });

  it('seeds every player exactly once', () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8, 16]) {
      const players = Array.from({ length: n }, (_, index) => `p${index}`);
      const rounds = buildSingleEliminationBracket(players, idFactory());
      expect([...firstRoundPlayers(rounds)].sort()).toEqual([...players].sort());
    }
  });

  it('links every non-final match to an existing next match', () => {
    const players = Array.from({ length: 8 }, (_, index) => `p${index}`);
    const rounds = buildSingleEliminationBracket(players, idFactory());
    const ids = new Set(allMatches(rounds).map((match) => match.id));

    const nonFinal = allMatches(rounds).filter((match) => match.round_number < rounds.length);
    expect(nonFinal.length).toBeGreaterThan(0);
    for (const match of nonFinal) {
      expect(match.next_match_id).toBeTruthy();
      expect(ids.has(match.next_match_id as string)).toBe(true);
      expect([1, 2]).toContain(match.next_match_player_slot);
    }
  });

  it('creates one match per two players in each round', () => {
    const players = Array.from({ length: 8 }, (_, index) => `p${index}`);
    const rounds = buildSingleEliminationBracket(players, idFactory());
    expect(rounds.map((round) => round.matches.length)).toEqual([4, 2, 1]);
    expect(rounds.map((round) => round.name)).toEqual(['Quarterfinals', 'Semifinals', 'Final']);
  });
});

describe('buildRoundRobinBracket', () => {
  it('creates every pairing exactly once for an even player count', () => {
    const players = ['a', 'b', 'c', 'd'];
    const rounds = buildRoundRobinBracket(players, idFactory());
    expect(rounds).toHaveLength(3);

    const pairs = allMatches(rounds).map((match) =>
      [match.player1_id, match.player2_id].sort().join('-'),
    );
    expect(pairs.sort()).toEqual(['a-b', 'a-c', 'a-d', 'b-c', 'b-d', 'c-d']);
  });

  it('gives each player a bye when the count is odd', () => {
    const players = ['a', 'b', 'c', 'd', 'e'];
    const rounds = buildRoundRobinBracket(players, idFactory());
    expect(rounds).toHaveLength(5);

    for (const round of rounds) {
      const playing = new Set(
        round.matches.flatMap((match) => [match.player1_id, match.player2_id]),
      );
      expect(playing.size).toBe(4);
    }

    const pairs = allMatches(rounds).map((match) =>
      [match.player1_id, match.player2_id].sort().join('-'),
    );
    expect(new Set(pairs).size).toBe(10);
  });
});
