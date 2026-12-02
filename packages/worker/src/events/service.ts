import {
  CreateEventSchema,
  UpdateEventSchema,
  EventCursorSchema,
  EventSchema,
  EventParticipantSchema,
  ROLE_ADMIN,
  STORE_ROLE_MANAGER,
  STORE_ROLE_OWNER,
} from '@tcg/shared';
import type { Role } from '@tcg/shared';

import type { createSecretClient } from '../db/client.js';
import { validate } from '../lib/validation.js';
import {
  findEventsPaginated,
  findEventById,
  countEventParticipants,
  countConfirmedParticipants,
  insertEvent,
  updateEvent,
  findEventOwner,
  findEventParticipants,
  findEventForJoin,
  reserveEventParticipant,
  findParticipant,
  updateParticipant,
  findStoreForOrganizer,
  findStoreRoleForUser,
} from './repository.js';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MANAGING_STORE_ROLES = [STORE_ROLE_OWNER, STORE_ROLE_MANAGER];

export type OrganizerResolution =
  | { organizer_user_id: string; organizer_store_id: null }
  | { organizer_user_id: null; organizer_store_id: string };

/**
 * Decides who organizes an event. The client may only request one of its own
 * stores; it can never assign an event to another user. The database enforces
 * that exactly one of the two organizer columns is filled.
 */
export async function resolveOrganizer(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  organizerStoreId?: string,
): Promise<{ organizer: OrganizerResolution | null; error: string | null }> {
  if (!organizerStoreId) {
    return { organizer: { organizer_user_id: userId, organizer_store_id: null }, error: null };
  }

  const { data: store, error: storeError } = await findStoreForOrganizer(
    supabase,
    organizerStoreId,
  );
  if (storeError || !store) return { organizer: null, error: 'Store not found' };
  if (store.status !== 'active') return { organizer: null, error: 'Store is suspended' };

  const { data: membership, error: membershipError } = await findStoreRoleForUser(
    supabase,
    organizerStoreId,
    userId,
  );
  if (membershipError) return { organizer: null, error: 'Failed to verify store membership' };
  if (!membership || !MANAGING_STORE_ROLES.includes(membership.role)) {
    return { organizer: null, error: 'You cannot create events for this store' };
  }

  return {
    organizer: { organizer_user_id: null, organizer_store_id: organizerStoreId },
    error: null,
  };
}

export async function listEvents(
  supabase: ReturnType<typeof createSecretClient>,
  params: {
    limit?: string;
    cursor?: string;
    type?: string;
    status?: string;
    tcgId?: string;
  },
) {
  let limit = DEFAULT_PAGE_SIZE;
  if (params.limit) {
    const parsed = Number.parseInt(params.limit, 10);
    if (!Number.isNaN(parsed)) limit = Math.min(Math.max(parsed, 1), MAX_PAGE_SIZE);
  }

  let cursor: { scheduled_at: string; id: string } | null = null;
  if (params.cursor) {
    try {
      const decoded = Buffer.from(params.cursor, 'base64').toString('utf8');
      const parsed = EventCursorSchema.safeParse(JSON.parse(decoded));
      if (!parsed.success) return { data: null, error: 'Invalid cursor', meta: null };
      cursor = parsed.data;
    } catch {
      return { data: null, error: 'Invalid cursor', meta: null };
    }
  }

  const { data: rows, error } = await findEventsPaginated(supabase, {
    cursor,
    limit: limit + 1,
    type: params.type,
    status: params.status,
    tcgId: params.tcgId,
  });

  if (error) return { data: null, error: 'Failed to load events', meta: null };

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1] as { scheduled_at: string; id: string } | undefined;
  const nextCursor =
    hasMore && last
      ? Buffer.from(JSON.stringify({ scheduled_at: last.scheduled_at, id: last.id })).toString(
          'base64',
        )
      : null;

  return {
    data: page,
    error: null,
    meta: { next_cursor: nextCursor, limit },
  };
}

export async function getEvent(
  supabase: ReturnType<typeof createSecretClient>,
  id: string,
  viewer?: { id: string; role: Role } | null,
) {
  const { data: event, error } = await findEventById(supabase, id);
  if (error || !event) return { data: null, error: 'Event not found', meta: null };

  const canSeeDraft =
    event.status !== 'draft' ||
    viewer?.role === ROLE_ADMIN ||
    viewer?.id === event.created_by_user_id;
  if (!canSeeDraft) return { data: null, error: 'Event not found', meta: null };

  const { count, error: countError } = await countEventParticipants(supabase, id);
  if (countError) return { data: null, error: 'Failed to load event', meta: null };

  return {
    data: { ...EventSchema.parse(event), participant_count: count ?? 0 },
    error: null,
    meta: null,
  };
}

export async function createEvent(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  body: unknown,
) {
  const parsed = validate(CreateEventSchema, body);
  if (!parsed.success) {
    return { data: null, error: parsed.error, meta: null };
  }

  if (parsed.data.type === 'tournament') {
    return {
      data: null,
      error: 'Tournaments must be created through /api/tournaments',
      meta: null,
    };
  }

  const { organizer, error: organizerError } = await resolveOrganizer(
    supabase,
    userId,
    parsed.data.organizer_store_id,
  );
  if (organizerError || !organizer) {
    return { data: null, error: organizerError ?? 'Invalid organizer', meta: null };
  }

  const defaultStatus = parsed.data.type === 'trading' ? 'planned' : 'open';
  const { data, error } = await insertEvent(supabase, {
    ...(parsed.data as Record<string, unknown>),
    ...organizer,
    created_by_user_id: userId,
    status: defaultStatus,
  });

  if (error || !data) {
    return { data: null, error: error?.message ?? 'Failed to create event', meta: null };
  }
  return { data: EventSchema.parse(data), error: null, meta: null };
}

export async function updateEventById(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  userRole: Role,
  eventId: string,
  body: unknown,
) {
  const { data: existing, error: existingError } = await findEventOwner(supabase, eventId);
  if (existingError || !existing) return { data: null, error: 'Event not found', meta: null };
  if (existing.created_by_user_id !== userId && userRole !== ROLE_ADMIN) {
    return { data: null, error: 'Forbidden', meta: null };
  }

  const parsed = validate(UpdateEventSchema, body);
  if (!parsed.success) return { data: null, error: parsed.error, meta: null };

  if (parsed.data.max_participants != null) {
    const { count, error: countError } = await countEventParticipants(supabase, eventId);
    if (countError) return { data: null, error: 'Failed to load event', meta: null };
    if ((count ?? 0) > parsed.data.max_participants) {
      return {
        data: null,
        error: `Capacity cannot be lower than the current participant count (${count})`,
        meta: null,
      };
    }
  }

  const { data, error } = await updateEvent(supabase, eventId, {
    ...(parsed.data as Record<string, unknown>),
    updated_at: new Date().toISOString(),
  });
  if (error || !data) {
    return { data: null, error: error?.message ?? 'Failed to update event', meta: null };
  }
  return { data: EventSchema.parse(data), error: null, meta: null };
}

export async function cancelEvent(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  userRole: Role,
  eventId: string,
) {
  const { data: existing, error: existingError } = await findEventOwner(supabase, eventId);
  if (existingError || !existing) return { data: null, error: 'Event not found', meta: null };
  if (existing.created_by_user_id !== userId && userRole !== ROLE_ADMIN) {
    return { data: null, error: 'Forbidden', meta: null };
  }

  const { error } = await updateEvent(supabase, eventId, {
    status: 'cancelled',
    updated_at: new Date().toISOString(),
  });
  if (error) return { data: null, error: error.message, meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function listParticipants(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
) {
  const { data, error } = await findEventParticipants(supabase, eventId);
  if (error) return { data: null, error: 'Failed to load participants', meta: null };
  return { data, error: null, meta: null };
}

export async function joinEvent(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  eventId: string,
) {
  const { data: event, error: eventError } = await findEventForJoin(supabase, eventId);
  if (eventError || !event) return { data: null, error: 'Event not found', meta: null };

  if (event.type !== 'match' && event.type !== 'trading') {
    return {
      data: null,
      error: 'Only matches and trading sessions support direct joining',
      meta: null,
    };
  }
  if (event.type === 'trading' && !['planned', 'active'].includes(event.status ?? '')) {
    return { data: null, error: 'Trading session is not open for joining', meta: null };
  }
  if (event.type === 'match' && event.status !== 'open') {
    return { data: null, error: 'Event is not open for joining', meta: null };
  }
  if (event.created_by_user_id === userId) {
    return { data: null, error: 'Cannot join your own event', meta: null };
  }

  const reservation = await reserveEventParticipant(supabase, event.id, userId, 'opponent');
  const { data: participant, error } = reservation;

  if (error) return { data: null, error, meta: null };
  if (!participant) {
    const reason = (reservation as { reason?: string }).reason;
    const message =
      reason === 'full'
        ? 'Event is full'
        : reason === 'already_joined'
          ? 'Already joined'
          : 'Failed to join event';
    return { data: null, error: message, meta: null };
  }

  return { data: EventParticipantSchema.parse(participant), error: null, meta: null };
}

async function syncMatchStatus(
  supabase: ReturnType<typeof createSecretClient>,
  eventId: string,
  eventType: string,
  currentStatus: string,
) {
  if (eventType !== 'match') return;

  const { count } = await countConfirmedParticipants(supabase, eventId);
  if (count == null) return;

  if (count >= 2 && currentStatus === 'open') {
    await updateEvent(supabase, eventId, {
      status: 'confirmed',
      updated_at: new Date().toISOString(),
    });
  } else if (count < 2 && currentStatus === 'confirmed') {
    await updateEvent(supabase, eventId, {
      status: 'open',
      updated_at: new Date().toISOString(),
    });
  }
}

export async function confirmParticipation(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  eventId: string,
) {
  const { data: event } = await findEventForJoin(supabase, eventId);
  if (!event) return { data: null, error: 'Event not found', meta: null };

  const { data: participant, error } = await findParticipant(supabase, eventId, userId);
  if (error || !participant) return { data: null, error: 'Not a participant', meta: null };
  if (participant.status === 'confirmed') {
    return { data: null, error: 'Participation already confirmed', meta: null };
  }

  const { data, error: updateError } = await updateParticipant(
    supabase,
    participant.id as string,
    { status: 'confirmed', confirmed_at: new Date().toISOString() },
    participant.status as string,
  );
  if (updateError || !data) {
    return { data: null, error: updateError ?? 'Failed to confirm participation', meta: null };
  }

  await syncMatchStatus(supabase, eventId, event.type, event.status ?? 'open');
  return { data: EventParticipantSchema.parse(data), error: null, meta: null };
}

export async function declineParticipation(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  eventId: string,
) {
  const { data: event } = await findEventForJoin(supabase, eventId);
  if (!event) return { data: null, error: 'Event not found', meta: null };

  const { data: participant, error } = await findParticipant(supabase, eventId, userId);
  if (error || !participant) return { data: null, error: 'Not a participant', meta: null };
  if (participant.status === 'declined') {
    return { data: null, error: 'Participation already declined', meta: null };
  }

  const { data, error: updateError } = await updateParticipant(
    supabase,
    participant.id as string,
    { status: 'declined' },
    participant.status as string,
  );
  if (updateError || !data) {
    return { data: null, error: updateError ?? 'Failed to decline participation', meta: null };
  }

  await syncMatchStatus(supabase, eventId, event.type, event.status ?? 'open');
  return { data: EventParticipantSchema.parse(data), error: null, meta: null };
}
