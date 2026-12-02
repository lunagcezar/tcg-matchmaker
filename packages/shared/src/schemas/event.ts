import { z } from 'zod';

import { MAX_EVENT_HORIZON_MS } from '../constants.js';

const isoDateTime = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'Invalid date/time' });

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const bestOf = z
  .number()
  .int()
  .refine((value) => value === 1 || value === 3 || value === 5, {
    message: 'best_of must be 1, 3 or 5',
  });

export const EventCursorSchema = z.object({
  scheduled_at: isoDateTime,
  id: z.string().uuid(),
});

const eventFields = {
  country: z.string().max(100).default('Brasil'),
  state: z.string().max(100).default('Ceará'),
  city: z.string().max(100).default('Fortaleza'),
  custom_location_name: z.string().max(200).optional(),
  lat: latitude,
  lng: longitude,
  name: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  details: z.string().max(5000).optional(),
  scheduled_at: isoDateTime,
  end_at: isoDateTime.optional(),
  tcg_id: z.string().uuid().optional(),
  format_id: z.string().uuid().optional(),
  max_participants: z.number().int().min(2).max(512).optional(),
  bracket_type: z
    .enum(['single_elimination', 'double_elimination', 'round_robin', 'swiss', 'pool_play'])
    .optional(),
  best_of: bestOf.optional(),
} as const;

function validateScheduleWindow(
  data: { scheduled_at: string; end_at?: string },
  ctx: z.RefinementCtx,
) {
  const timestamp = new Date(data.scheduled_at).getTime();
  if (Number.isNaN(timestamp)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Invalid scheduled date',
      path: ['scheduled_at'],
    });
  } else if (timestamp <= Date.now()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Event date must be in the future',
      path: ['scheduled_at'],
    });
  } else if (timestamp > Date.now() + MAX_EVENT_HORIZON_MS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Event date must be within 1 year',
      path: ['scheduled_at'],
    });
  }

  if (data.end_at) {
    const end = new Date(data.end_at).getTime();
    if (Number.isNaN(end)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid end date',
        path: ['end_at'],
      });
    } else if (end <= timestamp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'End date must be after the start date',
        path: ['end_at'],
      });
    }
  }
}

export const CreateEventSchema = z
  .object({
    type: z.enum(['match', 'tournament', 'trading']),
    /**
     * A client may only request that the event belongs to one of its stores.
     * The effective personal organizer is always the authenticated user and is
     * resolved by the server.
     */
    organizer_store_id: z.string().uuid().optional(),
    ...eventFields,
  })
  .superRefine(validateScheduleWindow);

export const UpdateEventSchema = z
  .object({
    name: z.string().max(200).optional(),
    description: z.string().max(2000).optional(),
    details: z.string().max(5000).optional(),
    scheduled_at: isoDateTime.optional(),
    end_at: isoDateTime.nullable().optional(),
    max_participants: z.number().int().min(2).max(512).nullable().optional(),
    lat: latitude.optional(),
    lng: longitude.optional(),
    custom_location_name: z.string().max(200).nullable().optional(),
    tcg_id: z.string().uuid().nullable().optional(),
    format_id: z.string().uuid().nullable().optional(),
    bracket_type: z
      .enum(['single_elimination', 'double_elimination', 'round_robin', 'swiss', 'pool_play'])
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.scheduled_at) {
      const timestamp = new Date(data.scheduled_at).getTime();
      if (Number.isNaN(timestamp)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid scheduled date',
          path: ['scheduled_at'],
        });
      } else if (timestamp <= Date.now()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Event date must be in the future',
          path: ['scheduled_at'],
        });
      } else if (timestamp > Date.now() + MAX_EVENT_HORIZON_MS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Event date must be within 1 year',
          path: ['scheduled_at'],
        });
      }
    }
    if (data.scheduled_at && data.end_at) {
      if (new Date(data.end_at).getTime() <= new Date(data.scheduled_at).getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'End date must be after the start date',
          path: ['end_at'],
        });
      }
    }
  });

export const EventSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['match', 'tournament', 'trading']),
  created_by_user_id: z.string().uuid(),
  organizer_user_id: z.string().uuid().nullable(),
  organizer_store_id: z.string().uuid().nullable(),
  country: z.string(),
  state: z.string(),
  city: z.string(),
  custom_location_name: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  name: z.string().nullable(),
  description: z.string().nullable(),
  details: z.string().nullable(),
  scheduled_at: z.string(),
  end_at: z.string().nullable(),
  status: z.enum([
    'open',
    'challenged',
    'confirmed',
    'in_progress',
    'active',
    'completed',
    'cancelled',
    'draft',
    'planned',
  ]),
  tcg_id: z.string().uuid().nullable(),
  tcg_name: z.string().nullable(),
  format_id: z.string().uuid().nullable(),
  format_name: z.string().nullable(),
  max_participants: z.number().int().nullable(),
  bracket_type: z
    .enum(['single_elimination', 'double_elimination', 'round_robin', 'swiss', 'pool_play'])
    .nullable(),
  best_of: z.number().int().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export const EventParticipantSchema = z.object({
  id: z.string().uuid(),
  event_id: z.string().uuid(),
  user_id: z.string().uuid(),
  role: z.enum(['opponent', 'participant']),
  status: z.enum(['pending', 'confirmed', 'declined', 'checked_in']),
  confirmed_at: z.string().nullable(),
  score: z.string().nullable(),
  placement: z.number().int().nullable(),
  seed: z.number().int().nullable(),
  created_at: z.string(),
});

export const ReportMatchSchema = z
  .object({
    winner_id: z.string().uuid(),
    score_player1: z.number().int().min(0).max(99).optional(),
    score_player2: z.number().int().min(0).max(99).optional(),
  })
  .refine(
    (data) => {
      if (data.score_player1 != null && data.score_player2 != null) {
        const total = data.score_player1 + data.score_player2;
        return total > 0 && data.score_player1 !== data.score_player2;
      }
      return true;
    },
    { message: 'Scores must be different and sum to at least 1' },
  );

export const WalkoverSchema = z.object({
  winner_id: z.string().uuid().optional(),
});

export const MatchSchema = EventSchema;
export const TradingSessionSchema = EventSchema;
export const TournamentSchema = EventSchema;
export const TournamentParticipantSchema = EventParticipantSchema;

export type CreateEventInput = z.input<typeof CreateEventSchema>;
export type UpdateEventInput = z.input<typeof UpdateEventSchema>;
export type Event = z.infer<typeof EventSchema>;
export type Match = z.infer<typeof MatchSchema>;
export type TradingSession = z.infer<typeof TradingSessionSchema>;
export type Tournament = z.infer<typeof TournamentSchema>;
export type EventParticipant = z.infer<typeof EventParticipantSchema>;
export type TournamentParticipant = z.infer<typeof TournamentParticipantSchema>;
export type ReportMatchInput = z.input<typeof ReportMatchSchema>;
