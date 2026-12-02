import { CreateReportSchema, ReportSchema, ROLES } from '@tcg/shared';

import { adminDeleteAccount } from '../auth/service.js';
import type { createSecretClient } from '../db/client.js';
import { validate } from '../lib/validation.js';
import {
  insertReport,
  findPendingReport,
  targetExists,
  findAllReports,
  updateReport,
  findAllUsers,
  banUser,
  unbanUser,
  unsuspendUser,
  findUserById,
  promoteUser,
  removeUserAvatar,
  insertAuditLog,
  findRecentAuditLog,
} from './repository.js';

const DEFAULT_ADMIN_LIST_LIMIT = 100;
const MAX_ADMIN_LIST_LIMIT = 200;

function parseListLimit(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? String(DEFAULT_ADMIN_LIST_LIMIT), 10);
  if (Number.isNaN(parsed)) return DEFAULT_ADMIN_LIST_LIMIT;
  return Math.min(Math.max(parsed, 1), MAX_ADMIN_LIST_LIMIT);
}

/**
 * Writes the audit record before mutating state. If the audit record cannot be
 * written the action is aborted, so no moderation action can happen untraced.
 */
async function logAudit(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  details?: Record<string, unknown>,
) {
  const { error } = await insertAuditLog(supabase, {
    action,
    actor_id: actorId,
    target_type: targetType,
    target_id: targetId,
    details: details ?? null,
  });
  return error?.message ?? null;
}

export async function createReport(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  body: unknown,
) {
  const parsed = validate(CreateReportSchema, body);
  if (!parsed.success) {
    return { data: null, error: parsed.error, meta: null };
  }

  if (parsed.data.target_type === 'user' && parsed.data.target_id === userId) {
    return { data: null, error: 'You cannot report yourself', meta: null };
  }

  const { exists, error: targetError } = await targetExists(
    supabase,
    parsed.data.target_type,
    parsed.data.target_id,
  );
  if (targetError) return { data: null, error: 'Failed to create report', meta: null };
  if (!exists) return { data: null, error: 'Reported target does not exist', meta: null };

  const { data: pending } = await findPendingReport(
    supabase,
    userId,
    parsed.data.target_type,
    parsed.data.target_id,
  );
  if (pending) return { data: null, error: 'You already reported this target', meta: null };

  const { data, error } = await insertReport(supabase, {
    ...(parsed.data as Record<string, unknown>),
    reporter_id: userId,
  });
  if (error || !data) {
    return { data: null, error: error?.message ?? 'Failed to create report', meta: null };
  }
  return { data: ReportSchema.parse(data), error: null, meta: null };
}

export async function listReports(
  supabase: ReturnType<typeof createSecretClient>,
  rawLimit?: string,
) {
  const { data, error } = await findAllReports(supabase, parseListLimit(rawLimit));
  if (error) return { data: null, error: 'Failed to load reports', meta: null };
  return { data, error: null, meta: null };
}

export async function resolveReport(
  supabase: ReturnType<typeof createSecretClient>,
  userId: string,
  reportId: string,
  body: { status: string; admin_notes?: string },
) {
  if (body.status !== 'resolved' && body.status !== 'dismissed') {
    return { data: null, error: "Status must be 'resolved' or 'dismissed'", meta: null };
  }

  const auditError = await logAudit(supabase, userId, 'report_resolved', 'report', reportId, {
    status: body.status,
  });
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const { data, error } = await updateReport(supabase, reportId, {
    status: body.status,
    admin_notes: body.admin_notes ?? null,
    resolved_at: new Date().toISOString(),
  });
  if (error || !data) return { data: null, error: 'Report not found', meta: null };
  return { data: ReportSchema.parse(data), error: null, meta: null };
}

export async function listUsers(
  supabase: ReturnType<typeof createSecretClient>,
  rawLimit?: string,
) {
  const { data, error } = await findAllUsers(supabase, parseListLimit(rawLimit));
  if (error) return { data: null, error: 'Failed to load users', meta: null };
  return { data, error: null, meta: null };
}

export async function deleteUser(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  targetId: string,
) {
  if (actorId === targetId) {
    return {
      data: null,
      error: 'Use the account settings page to delete your own account',
      meta: null,
    };
  }

  const auditError = await logAudit(supabase, actorId, 'user_deleted', 'user', targetId);
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const result = await adminDeleteAccount(supabase, targetId);
  if (result.error) return result;
  return { data: { success: true }, error: null, meta: null };
}

export async function banUserAction(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  targetId: string,
) {
  const auditError = await logAudit(supabase, actorId, 'user_banned', 'user', targetId);
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const { data, error } = await banUser(supabase, targetId);
  if (error || !data) return { data: null, error: 'User not found', meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function unbanUserAction(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  targetId: string,
) {
  const auditError = await logAudit(supabase, actorId, 'user_unbanned', 'user', targetId);
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const { data, error } = await unbanUser(supabase, targetId);
  if (error || !data) return { data: null, error: 'User not found', meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function unsuspendUserAction(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  targetId: string,
) {
  const auditError = await logAudit(supabase, actorId, 'user_unsuspended', 'user', targetId);
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const { data, error } = await unsuspendUser(supabase, targetId);
  if (error || !data) return { data: null, error: 'User not found', meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function promoteUserAction(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  targetId: string,
) {
  const { data: target, error: targetError } = await findUserById(supabase, targetId);
  if (targetError) return { data: null, error: 'Failed to load user', meta: null };
  if (!target) return { data: null, error: 'User not found', meta: null };
  if (target.role === ROLES[2]) {
    return { data: null, error: 'User is already an admin', meta: null };
  }

  const auditError = await logAudit(supabase, actorId, 'user_promoted', 'user', targetId);
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const { error } = await promoteUser(supabase, targetId);
  if (error) return { data: null, error: error.message, meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function removeAvatar(
  supabase: ReturnType<typeof createSecretClient>,
  actorId: string,
  targetId: string,
) {
  const auditError = await logAudit(supabase, actorId, 'avatar_removed', 'user', targetId);
  if (auditError) return { data: null, error: 'Failed to write audit log', meta: null };

  const { data, error } = await removeUserAvatar(supabase, targetId);
  if (error || !data) return { data: null, error: 'User not found', meta: null };
  return { data: { success: true }, error: null, meta: null };
}

export async function getAuditLog(
  supabase: ReturnType<typeof createSecretClient>,
  rawLimit?: string,
) {
  const { data, error } = await findRecentAuditLog(supabase, parseListLimit(rawLimit));
  if (error) return { data: null, error: 'Failed to load audit log', meta: null };
  return { data, error: null, meta: null };
}
