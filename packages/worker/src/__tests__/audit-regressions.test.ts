import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(),
}));

import { ROLES } from '@tcg/shared';

import type { createSecretClient } from '../db/client.js';
import { createEvent, joinEvent } from '../events/service.js';
import { authMiddleware } from '../middleware/auth.js';
import { dbClientMiddleware } from '../middleware/db.js';
import { addMember, removeMember } from '../stores/service.js';
import { chain, env, testUserId, testUserId2, toMockResponse } from '../test-utils/supabase.js';
import { createTournament, startTournament, reportMatchResult } from '../tournaments/service.js';
import type { Bindings, Variables } from '../types/hono.js';

type Db = ReturnType<typeof createSecretClient>;

function db(tableHandlers: Record<string, unknown>, rpc?: unknown): Db {
  return {
    from: vi.fn().mockImplementation((table: string) => tableHandlers[table] ?? chain()),
    rpc: rpc ?? vi.fn().mockResolvedValue({ data: null, error: null }),
  } as unknown as Db;
}

const future = () => new Date(Date.now() + 86_400_000).toISOString();
const eventId = '00000000-0000-0000-0000-000000000100';

describe('audit remediation: authentication', () => {
  it('blocks suspended accounts in the auth middleware', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    (createClient as ReturnType<typeof vi.fn>).mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: testUserId } }, error: null }),
      },
      from: vi.fn().mockReturnValue(
        chain({
          single: vi.fn().mockResolvedValue(
            toMockResponse({
              id: testUserId,
              email: 'a@b.com',
              username: 'u',
              role: 'player',
              banned_at: null,
              suspended_at: '2026-01-01T00:00:00.000Z',
              locked_until: null,
              deleted_at: null,
            }),
          ),
        }),
      ),
    });

    const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()
      .use('*', dbClientMiddleware)
      .use('*', authMiddleware)
      .get('/protected', (c) => c.json({ data: { ok: true }, error: null, meta: null }));

    const res = await app.request('/protected', { headers: { Authorization: 'Bearer t' } }, env);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('suspended');
  });

  it('blocks accounts whose lock is still active', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    (createClient as ReturnType<typeof vi.fn>).mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: testUserId } }, error: null }),
      },
      from: vi.fn().mockReturnValue(
        chain({
          single: vi.fn().mockResolvedValue(
            toMockResponse({
              id: testUserId,
              email: 'a@b.com',
              username: 'u',
              role: 'player',
              banned_at: null,
              suspended_at: null,
              locked_until: new Date(Date.now() + 600_000).toISOString(),
              deleted_at: null,
            }),
          ),
        }),
      ),
    });

    const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()
      .use('*', dbClientMiddleware)
      .use('*', authMiddleware)
      .get('/protected', (c) => c.json({ data: { ok: true }, error: null, meta: null }));

    const res = await app.request('/protected', { headers: { Authorization: 'Bearer t' } }, env);
    expect(res.status).toBe(403);
  });
});

describe('audit remediation: events', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects tournaments created through the generic event route', async () => {
    const result = await createEvent(db({}), testUserId, {
      type: 'tournament',
      scheduled_at: future(),
      lat: -3.7,
      lng: -38.5,
    });
    expect(result.error).toContain('/api/tournaments');
  });

  it('rejects store events when the user is not an owner or manager', async () => {
    const supabase = db({
      game_stores: chain({
        single: vi.fn().mockResolvedValue(toMockResponse({ id: eventId, status: 'active' })),
      }),
      store_memberships: chain({
        maybeSingle: vi.fn().mockResolvedValue(toMockResponse({ role: 'staff' })),
      }),
    });

    const result = await createEvent(supabase, testUserId, {
      type: 'match',
      organizer_store_id: eventId,
      scheduled_at: future(),
      lat: -3.7,
      lng: -38.5,
    });

    expect(result.error).toBe('You cannot create events for this store');
  });

  it('rejects joining a full event through the atomic reservation', async () => {
    const supabase = db(
      {
        events: chain({
          single: vi.fn().mockResolvedValue(
            toMockResponse({
              id: eventId,
              type: 'match',
              status: 'open',
              max_participants: 2,
              created_by_user_id: testUserId2,
            }),
          ),
        }),
      },
      vi.fn().mockResolvedValue({ data: { ok: false, reason: 'full' }, error: null }),
    );

    const result = await joinEvent(supabase, testUserId, eventId);
    expect(result.error).toBe('Event is full');
  });

  it('rejects invalid pagination cursors', async () => {
    const { listEvents } = await import('../events/service.js');
    const result = await listEvents(db({}), { cursor: 'bm90LWpzb24=' });
    expect(result.error).toBe('Invalid cursor');
  });
});

describe('audit remediation: tournaments', () => {
  it('rejects a player without organizer role', async () => {
    const result = await createTournament(
      db({}),
      { id: testUserId, role: ROLES[0] },
      {
        type: 'tournament',
        scheduled_at: future(),
        lat: -3.7,
        lng: -38.5,
        bracket_type: 'single_elimination',
      },
    );
    expect(result.error).toContain('Only organizers and admins');
  });

  it('refuses to start a format that is not implemented yet', async () => {
    const supabase = db({
      events: chain({
        single: vi.fn().mockResolvedValue(
          toMockResponse({
            id: eventId,
            type: 'tournament',
            status: 'open',
            created_by_user_id: testUserId,
            organizer_user_id: testUserId,
            organizer_store_id: null,
            bracket_type: 'swiss',
          }),
        ),
      }),
    });

    const result = await startTournament(supabase, { id: testUserId, role: ROLES[1] }, eventId);
    expect(result.error).toContain('not available yet');
  });

  it('refuses to start with fewer than two checked-in players', async () => {
    const supabase = db({
      events: chain({
        single: vi.fn().mockResolvedValue(
          toMockResponse({
            id: eventId,
            type: 'tournament',
            status: 'open',
            created_by_user_id: testUserId,
            organizer_user_id: testUserId,
            organizer_store_id: null,
            bracket_type: 'single_elimination',
          }),
        ),
      }),
      event_participants: chain({
        order: vi
          .fn()
          .mockResolvedValue(toMockResponse([{ user_id: testUserId, status: 'checked_in' }])),
      }),
    });

    const result = await startTournament(supabase, { id: testUserId, role: ROLES[1] }, eventId);
    expect(result.error).toContain('At least 2 checked-in players');
  });

  it('rejects a winner that is not one of the match players', async () => {
    const supabase = db({
      bracket_matches: chain({
        single: vi.fn().mockResolvedValue(
          toMockResponse({
            id: '00000000-0000-0000-0000-000000000300',
            round_id: '00000000-0000-0000-0000-000000000200',
            player1_id: testUserId,
            player2_id: testUserId2,
            status: 'pending',
            next_match_id: null,
            next_match_player_slot: null,
          }),
        ),
      }),
      bracket_rounds: chain({
        single: vi.fn().mockResolvedValue(toMockResponse({ event_id: eventId })),
      }),
      events: chain({
        single: vi.fn().mockResolvedValue(
          toMockResponse({
            id: eventId,
            type: 'tournament',
            status: 'in_progress',
            created_by_user_id: testUserId,
            bracket_type: 'single_elimination',
          }),
        ),
      }),
    });

    const result = await reportMatchResult(
      supabase,
      { id: testUserId, role: ROLES[1] },
      '00000000-0000-0000-0000-000000000300',
      { winner_id: '00000000-0000-0000-0000-000000000999', score_player1: 2, score_player2: 0 },
    );

    expect(result.error).toBe('Winner must be one of the match players');
  });

  it('propagates match update failures instead of reporting success', async () => {
    const supabase = db({
      bracket_matches: chain({
        single: vi.fn().mockResolvedValue(
          toMockResponse({
            id: '00000000-0000-0000-0000-000000000300',
            round_id: '00000000-0000-0000-0000-000000000200',
            player1_id: testUserId,
            player2_id: testUserId2,
            status: 'pending',
            next_match_id: null,
            next_match_player_slot: null,
          }),
        ),
        maybeSingle: vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'database unavailable' },
        }),
      }),
      bracket_rounds: chain({
        single: vi.fn().mockResolvedValue(toMockResponse({ event_id: eventId })),
      }),
      events: chain({
        single: vi.fn().mockResolvedValue(
          toMockResponse({
            id: eventId,
            type: 'tournament',
            status: 'in_progress',
            created_by_user_id: testUserId,
            bracket_type: 'single_elimination',
          }),
        ),
      }),
    });

    const result = await reportMatchResult(
      supabase,
      { id: testUserId, role: ROLES[1] },
      '00000000-0000-0000-0000-000000000300',
      { winner_id: testUserId, score_player1: 2, score_player2: 0 },
    );

    expect(result.error).toBe('database unavailable');
  });
});

describe('audit remediation: store member permissions', () => {
  const storeId = '00000000-0000-0000-0000-000000000100';
  const user = { id: testUserId, email: 'a@b.com', username: 'u', role: ROLES[0] };

  function memberDb(roles: string[]) {
    const maybeSingle = vi.fn();
    for (const role of roles) {
      maybeSingle.mockResolvedValueOnce(toMockResponse({ role }));
    }
    maybeSingle.mockResolvedValue(toMockResponse({ role: roles[roles.length - 1] }));
    return db({
      game_stores: chain({
        single: vi.fn().mockResolvedValue(toMockResponse({ id: storeId, status: 'active' })),
      }),
      store_memberships: chain({ maybeSingle }),
    });
  }

  it('does not let staff add members', async () => {
    const result = await addMember(memberDb(['staff']), user, storeId, {
      user_id: testUserId2,
      role: 'staff',
    });
    expect(result.error).toBe('Forbidden');
  });

  it('does not let a manager add another manager', async () => {
    const result = await addMember(memberDb(['manager']), user, storeId, {
      user_id: testUserId2,
      role: 'manager',
    });
    expect(result.error).toBe('Forbidden');
  });

  it('lets a manager remove staff but not another manager', async () => {
    const staffRemoval = await removeMember(
      memberDb(['manager', 'staff']),
      user,
      storeId,
      testUserId2,
    );
    expect(staffRemoval.data).toEqual({ success: true });

    const managerRemoval = await removeMember(
      memberDb(['manager', 'manager']),
      user,
      storeId,
      testUserId2,
    );
    expect(managerRemoval.error).toBe('Forbidden');
  });
});
