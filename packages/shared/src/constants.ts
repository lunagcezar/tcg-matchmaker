export const ROLES = ['player', 'organizer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_PLAYER = ROLES[0];
export const ROLE_ORGANIZER = ROLES[1];
export const ROLE_ADMIN = ROLES[2];

export const STORE_MEMBERSHIP_ROLES = ['owner', 'manager', 'staff'] as const;
export type StoreMembershipRole = (typeof STORE_MEMBERSHIP_ROLES)[number];

export const STORE_ROLE_OWNER = STORE_MEMBERSHIP_ROLES[0];
export const STORE_ROLE_MANAGER = STORE_MEMBERSHIP_ROLES[1];
export const STORE_ROLE_STAFF = STORE_MEMBERSHIP_ROLES[2];

export const BRACKET_TYPES = [
  'single_elimination',
  'double_elimination',
  'round_robin',
  'swiss',
  'pool_play',
] as const;
export type BracketType = (typeof BRACKET_TYPES)[number];

/**
 * Formats whose bracket generator is considered correct and safe to start.
 * The remaining formats stay selectable at creation time but cannot be started
 * until their algorithm has been implemented and covered by invariant tests.
 */
export const SUPPORTED_BRACKET_TYPES = ['single_elimination', 'round_robin'] as const;
export type SupportedBracketType = (typeof SUPPORTED_BRACKET_TYPES)[number];

export const EVENT_TYPES = ['match', 'tournament', 'trading'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_STATUSES = [
  'open',
  'challenged',
  'confirmed',
  'in_progress',
  'active',
  'completed',
  'cancelled',
  'draft',
  'planned',
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** Statuses that still occupy a capacity slot. */
export const PARTICIPANT_OCCUPYING_STATUSES = ['pending', 'confirmed', 'checked_in'] as const;

export const POLICY_VERSION = '1.0';

export const MAX_EVENT_HORIZON_MS = 365 * 24 * 60 * 60 * 1000;
export const MIN_TOURNAMENT_PLAYERS = 2;
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;
