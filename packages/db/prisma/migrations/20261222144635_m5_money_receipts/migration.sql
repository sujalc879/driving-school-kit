BEGIN;
ALTER TABLE receipt_files
  ADD COLUMN claim_id uuid,
  ADD COLUMN claimed_at timestamptz(6),
  ADD COLUMN logo_key text,
  ADD COLUMN render_input jsonb,
  ADD CONSTRAINT receipt_files_claim_check CHECK (
    (claim_id IS NULL AND claimed_at IS NULL) OR
    (claim_id IS NOT NULL AND claimed_at IS NOT NULL AND render_status = 'pending' AND render_input IS NOT NULL)
  );
CREATE INDEX receipt_files_school_id_logo_key_idx ON receipt_files(school_id, logo_key);

-- Allow the one-time initialization of verified legacy pending fixtures.
CREATE FUNCTION public.keep_receipt_inputs() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR
     (NEW.id, NEW.school_id, NEW.payment_id, NEW.kind, NEW.created_at)
       IS DISTINCT FROM (OLD.id, OLD.school_id, OLD.payment_id, OLD.kind, OLD.created_at) OR
     ((OLD.render_input IS NOT NULL OR OLD.logo_key IS NOT NULL OR OLD.render_status <> 'pending')
       AND (NEW.render_input, NEW.logo_key) IS DISTINCT FROM (OLD.render_input, OLD.logo_key)) THEN
    RAISE EXCEPTION 'Receipt inputs are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_files_preserve_inputs BEFORE UPDATE OR DELETE ON receipt_files
FOR EACH ROW EXECUTE FUNCTION public.keep_receipt_inputs();

-- Validate the full replacement before retiring the narrower M4 constraint.
ALTER TABLE push_events ADD CONSTRAINT push_events_allowed_kind
  CHECK (kind IN ('new_student','schedule_changed','schedule_failed','receipt_failed'));
ALTER TABLE push_events DROP CONSTRAINT push_events_kind_check;
ALTER TABLE push_events RENAME CONSTRAINT push_events_allowed_kind TO push_events_kind_check;
COMMIT;
