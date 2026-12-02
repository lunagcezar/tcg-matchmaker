import { ref, type Ref } from 'vue';

import { apiGet } from '@/composables/useApi';

export interface TournamentBracketMatch {
  id: string;
  round: number;
  player1: string | null;
  player2: string | null;
  winner: string | null;
  status: string | null;
  score1: number;
  score2: number;
}

export interface BracketState {
  matches: Ref<TournamentBracketMatch[]>;
  loading: Ref<boolean>;
  loadBracket: () => Promise<void>;
}

export function useTournamentBracket(tournamentId: string): BracketState {
  const matches = ref<TournamentBracketMatch[]>([]) as Ref<TournamentBracketMatch[]>;
  const loading = ref(false);

  async function loadBracket() {
    loading.value = true;
    try {
      const j = await apiGet(`/api/tournaments/${tournamentId}/bracket`);
      const bracketData = j.data as Record<string, unknown> | null;
      const raw = (bracketData?.matches ?? []) as Record<string, unknown>[];
      const rounds = (bracketData?.rounds ?? []) as Record<string, unknown>[];

      // Matches reference their round by id; the round number lives on the round.
      const roundNumbers = new Map<string, number>();
      for (const round of rounds) {
        roundNumbers.set(round.id as string, (round.round_number as number) ?? 1);
      }

      matches.value = raw.map((m) => ({
        id: m.id as string,
        round: roundNumbers.get(m.round_id as string) ?? 1,
        player1: (m.player1_id as string | null) ?? null,
        player2: (m.player2_id as string | null) ?? null,
        winner: (m.winner_id as string | null) ?? null,
        status: (m.status as string | null) ?? null,
        score1: (m.score_player1 as number) ?? 0,
        score2: (m.score_player2 as number) ?? 0,
      }));
    } catch {
      console.warn('failed to load bracket');
    } finally {
      loading.value = false;
    }
  }

  return { matches, loading, loadBracket };
}
