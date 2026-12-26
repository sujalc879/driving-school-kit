BEGIN;

-- AlterTable
ALTER TABLE "push_events" ADD COLUMN     "reason" TEXT,
ADD COLUMN     "tickets" JSONB;

-- CreateIndex
CREATE INDEX "audit_log_at_id_idx" ON "audit_log"("at", "id");

-- CreateIndex
CREATE INDEX "messages_school_id_created_at_id_idx" ON "messages"("school_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "messages_created_at_id_idx" ON "messages"("created_at", "id");

ALTER TABLE push_events
  -- Only a short code. Expo's own error text can quote a phone's push token.
  ADD CONSTRAINT push_events_reason_check CHECK (
    reason IS NULL OR (status IN ('skipped', 'failed') AND reason ~ '^[A-Za-z0-9_]{1,64}$')
  ),
  ADD CONSTRAINT push_events_tickets_check CHECK (
    tickets IS NULL OR
    (status = 'recorded' AND recorded_at IS NOT NULL AND jsonb_typeof(tickets) = 'array')
  );
CREATE INDEX push_events_open_tickets_idx ON push_events (school_id, recorded_at)
  WHERE tickets IS NOT NULL;

-- A phone's token is unique across schools, but RLS hides another school's row. Whoever
-- signs in on the phone presents its token and takes it over. app_owner is still subject
-- to forced RLS, so these policies cover just the exact token set inside the function.
CREATE POLICY device_handover_read ON device_tokens FOR SELECT TO app_owner
  USING (expo_push_token = nullif(current_setting('app.device_handover_token', true), ''));
CREATE POLICY device_handover_delete ON device_tokens FOR DELETE TO app_owner
  USING (expo_push_token = nullif(current_setting('app.device_handover_token', true), ''));

-- Returns nothing, so the caller never learns whether another school had this phone.
CREATE FUNCTION public.device_token_release(token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  previous_token text := current_setting('app.device_handover_token', true);
BEGIN
  IF token IS NULL OR token = '' THEN
    RETURN;
  END IF;
  PERFORM set_config('app.device_handover_token', token, true);
  DELETE FROM public.device_tokens AS d WHERE d.expo_push_token = token;
  PERFORM set_config('app.device_handover_token', coalesce(previous_token, ''), true);
END;
$$;
REVOKE ALL ON FUNCTION public.device_token_release(text) FROM PUBLIC, app_admin;
GRANT EXECUTE ON FUNCTION public.device_token_release(text) TO app_user;

COMMIT;
