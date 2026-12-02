-- Audit remediation (spec-082)
-- Atomic invariants, indexes, RLS policies and the admin bootstrap guard.

-- ---------------------------------------------------------------------------
-- One-time admin bootstrap guard
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Atomic participant slot reservation (capacity + unique participation)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_event_participant(
  p_event_id UUID,
  p_user_id UUID,
  p_role TEXT DEFAULT 'opponent'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events;
  v_count INT;
  v_existing public.event_participants;
  v_row public.event_participants;
BEGIN
  -- Serialize reservations for the same event.
  PERFORM pg_advisory_xact_lock(hashtext(p_event_id::text));

  SELECT * INTO v_event
  FROM public.events
  WHERE id = p_event_id AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  SELECT * INTO v_existing
  FROM public.event_participants
  WHERE event_id = p_event_id AND user_id = p_user_id;

  IF FOUND THEN
    IF v_existing.status = 'declined' THEN
      UPDATE public.event_participants
      SET status = 'pending', role = p_role
      WHERE id = v_existing.id
      RETURNING * INTO v_row;
      RETURN jsonb_build_object('ok', true, 'reactivated', true, 'participant', to_jsonb(v_row));
    END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'already_joined');
  END IF;

  IF v_event.max_participants IS NOT NULL THEN
    SELECT count(*) INTO v_count
    FROM public.event_participants
    WHERE event_id = p_event_id AND status <> 'declined';

    IF v_count >= v_event.max_participants THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'full');
    END IF;
  END IF;

  INSERT INTO public.event_participants (event_id, user_id, role, status)
  VALUES (p_event_id, p_user_id, p_role, 'pending')
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'participant', to_jsonb(v_row));
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_event_participant(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_event_participant(UUID, UUID, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_event_participant(UUID, UUID, TEXT) TO service_role;

-- ---------------------------------------------------------------------------
-- Atomic store ownership transfer
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_store_ownership(
  p_store_id UUID,
  p_current_owner UUID,
  p_new_owner UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_role TEXT;
  v_target_role TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_store_id::text));

  SELECT role INTO v_current_role
  FROM public.store_memberships
  WHERE store_id = p_store_id AND user_id = p_current_owner;

  IF v_current_role IS DISTINCT FROM 'owner' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Only the current owner can transfer ownership');
  END IF;

  SELECT role INTO v_target_role
  FROM public.store_memberships
  WHERE store_id = p_store_id AND user_id = p_new_owner;

  IF v_target_role IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Add the user as a member before transferring ownership');
  END IF;

  UPDATE public.store_memberships
  SET role = 'manager'
  WHERE store_id = p_store_id AND user_id = p_current_owner;

  UPDATE public.store_memberships
  SET role = 'owner'
  WHERE store_id = p_store_id AND user_id = p_new_owner;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_store_ownership(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transfer_store_ownership(UUID, UUID, UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_store_ownership(UUID, UUID, UUID) TO service_role;

-- ---------------------------------------------------------------------------
-- Uniqueness required by the bracket generator (idempotent start)
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS idx_bracket_rounds_event_round
  ON public.bracket_rounds (event_id, round_number);

-- ---------------------------------------------------------------------------
-- Indexes for the most frequent query paths
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_events_scheduled_active
  ON public.events (scheduled_at, id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_events_type_status
  ON public.events (type, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_game_stores_name
  ON public.game_stores (name, id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON public.notifications (user_id)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_bracket_matches_round
  ON public.bracket_matches (round_id);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_created
  ON public.audit_log (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_memberships_user
  ON public.store_memberships (user_id);

CREATE INDEX IF NOT EXISTS idx_event_participants_event_status
  ON public.event_participants (event_id, status);

-- ---------------------------------------------------------------------------
-- Minimal RLS policies for direct client reads (Realtime)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;
