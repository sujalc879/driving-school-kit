BEGIN;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "attempt_no" INTEGER,
ADD COLUMN     "claim_id" UUID,
ADD COLUMN     "claimed_at" TIMESTAMPTZ(6),
ADD COLUMN     "client_request_id" UUID,
ADD COLUMN     "dispatch_started_at" TIMESTAMPTZ(6),
ADD COLUMN     "generation_id" UUID,
ADD COLUMN     "recipient_digest" TEXT,
ADD COLUMN     "retry_of_id" UUID,
ADD COLUMN     "template_version" INTEGER,
ADD COLUMN     "uncertain_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "wa_waba_id" TEXT;

-- AlterTable
ALTER TABLE "whatsapp_accounts" ADD COLUMN     "billing_status" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "driver" TEXT,
ADD COLUMN     "generation_id" UUID,
ADD COLUMN     "health_due_at" TIMESTAMPTZ(6),
ADD COLUMN     "test_passed_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "whatsapp_attempts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "client_request_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'pending',
    "generation_id" UUID,
    "state_hash" TEXT NOT NULL,
    "input_digest" TEXT,
    "input_enc" TEXT,
    "claim_id" UUID,
    "claimed_at" TIMESTAMPTZ(6),
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "whatsapp_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_callbacks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "generation_id" UUID NOT NULL,
    "event_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payload_enc" TEXT,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),

    CONSTRAINT "whatsapp_callbacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "whatsapp_attempts_school_id_owner_id_idx" ON "whatsapp_attempts"("school_id", "owner_id");

-- CreateIndex
CREATE INDEX "whatsapp_attempts_school_id_generation_id_idx" ON "whatsapp_attempts"("school_id", "generation_id");

-- CreateIndex
CREATE INDEX "whatsapp_attempts_school_id_stage_created_at_idx" ON "whatsapp_attempts"("school_id", "stage", "created_at");

-- CreateIndex
CREATE INDEX "whatsapp_attempts_school_id_expires_at_idx" ON "whatsapp_attempts"("school_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_attempts_school_id_id_key" ON "whatsapp_attempts"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_attempts_school_id_client_request_id_key" ON "whatsapp_attempts"("school_id", "client_request_id");

-- CreateIndex
CREATE INDEX "whatsapp_callbacks_school_id_account_id_idx" ON "whatsapp_callbacks"("school_id", "account_id");

-- CreateIndex
CREATE INDEX "whatsapp_callbacks_school_id_status_created_at_idx" ON "whatsapp_callbacks"("school_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_callbacks_school_id_id_key" ON "whatsapp_callbacks"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_callbacks_school_id_generation_id_event_key_key" ON "whatsapp_callbacks"("school_id", "generation_id", "event_key");

-- CreateIndex
CREATE INDEX "messages_school_id_generation_id_idx" ON "messages"("school_id", "generation_id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_school_id_retry_of_id_key" ON "messages"("school_id", "retry_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_school_id_client_request_id_key" ON "messages"("school_id", "client_request_id");

-- CreateIndex
CREATE INDEX "whatsapp_accounts_school_id_generation_id_idx" ON "whatsapp_accounts"("school_id", "generation_id");

-- AddForeignKey
ALTER TABLE "whatsapp_accounts" ADD CONSTRAINT "whatsapp_accounts_school_id_generation_id_fkey" FOREIGN KEY ("school_id", "generation_id") REFERENCES "whatsapp_attempts"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_attempts" ADD CONSTRAINT "whatsapp_attempts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_attempts" ADD CONSTRAINT "whatsapp_attempts_school_id_owner_id_fkey" FOREIGN KEY ("school_id", "owner_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_attempts" ADD CONSTRAINT "whatsapp_attempts_school_id_generation_id_fkey" FOREIGN KEY ("school_id", "generation_id") REFERENCES "whatsapp_attempts"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_callbacks" ADD CONSTRAINT "whatsapp_callbacks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_callbacks" ADD CONSTRAINT "whatsapp_callbacks_school_id_account_id_fkey" FOREIGN KEY ("school_id", "account_id") REFERENCES "whatsapp_accounts"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_callbacks" ADD CONSTRAINT "whatsapp_callbacks_school_id_generation_id_fkey" FOREIGN KEY ("school_id", "generation_id") REFERENCES "whatsapp_attempts"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_school_id_generation_id_fkey" FOREIGN KEY ("school_id", "generation_id") REFERENCES "whatsapp_attempts"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_school_id_retry_of_id_fkey" FOREIGN KEY ("school_id", "retry_of_id") REFERENCES "messages"("school_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE whatsapp_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON whatsapp_attempts TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON whatsapp_attempts TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_attempts TO app_user, app_admin;

ALTER TABLE whatsapp_callbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_callbacks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON whatsapp_callbacks TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON whatsapp_callbacks TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_callbacks TO app_user, app_admin;

ALTER TABLE whatsapp_attempts
  ADD CONSTRAINT whatsapp_attempts_stage_check CHECK (
    (kind = 'signup' AND generation_id IS NULL AND stage IN (
      'pending', 'submitted', 'exchanged', 'bound', 'subscribed', 'registered',
      'completed', 'failed', 'expired', 'superseded'))
    OR
    (kind = 'test' AND generation_id IS NOT NULL AND stage IN (
      'pending', 'matched', 'sent', 'completed', 'failed', 'expired', 'superseded'))
  ),
  ADD CONSTRAINT whatsapp_attempts_claim_check CHECK (
    (claim_id IS NULL AND claimed_at IS NULL) OR
    (claim_id IS NOT NULL AND claimed_at IS NOT NULL AND kind = 'signup' AND
      stage IN ('submitted', 'exchanged', 'bound', 'subscribed', 'registered'))
  ),
  ADD CONSTRAINT whatsapp_attempts_outcome_check CHECK (
    (stage = 'completed') = (completed_at IS NOT NULL) AND
    (stage = 'failed') = (error_code IS NOT NULL)
  ),
  -- A code, PIN, token, phrase or recipient never outlives the stage that needs it.
  ADD CONSTRAINT whatsapp_attempts_secret_check CHECK (
    state_hash ~ '^[a-f0-9]{64}$' AND
    (input_digest IS NULL OR input_digest ~ '^[a-f0-9]{64}$') AND
    (input_enc IS NULL OR (input_enc LIKE 'v1.%' AND
      stage NOT IN ('completed', 'failed', 'expired', 'superseded'))) AND
    (stage NOT IN ('submitted', 'exchanged') OR num_nonnulls(input_digest, input_enc) = 2)
  );

ALTER TABLE whatsapp_callbacks
  ADD CONSTRAINT whatsapp_callbacks_kind_check CHECK (
    kind IN ('message', 'opt_out', 'identity', 'status')
  ),
  ADD CONSTRAINT whatsapp_callbacks_state_check CHECK (
    (status = 'pending' AND payload_enc LIKE 'v1.%' AND payload_enc IS NOT NULL AND
      processed_at IS NULL AND error_code IS NULL) OR
    (status = 'failed' AND payload_enc LIKE 'v1.%' AND payload_enc IS NOT NULL AND
      processed_at IS NULL AND error_code IS NOT NULL) OR
    (status = 'processed' AND payload_enc IS NULL AND processed_at IS NOT NULL AND error_code IS NULL)
  );

ALTER TABLE whatsapp_accounts
  ADD CONSTRAINT whatsapp_accounts_billing_check CHECK (
    billing_status IN ('unknown', 'missing', 'confirmed')
  ),
  -- Synthetic identifiers can never become a live sender.
  ADD CONSTRAINT whatsapp_accounts_driver_check CHECK (
    driver IS NULL OR
    (driver = 'fake' AND waba_id LIKE 'waba-%' AND phone_number_id LIKE 'phone-%') OR
    (driver = 'meta' AND waba_id ~ '^[0-9]{1,40}$' AND phone_number_id ~ '^[0-9]{1,40}$')
  ),
  ADD CONSTRAINT whatsapp_accounts_assignment_check CHECK (
    num_nonnulls(generation_id, driver, waba_id, phone_number_id, business_token_enc) = 5 OR
    (status = 'disconnected' AND num_nonnulls(generation_id, test_passed_at) = 0)
  ),
  ADD CONSTRAINT whatsapp_accounts_connected_check CHECK (
    status <> 'connected' OR
    (billing_status = 'confirmed' AND num_nonnulls(test_passed_at, connected_at) = 2)
  );

-- A WhatsApp user belongs to at most one current student of a business in this school.
ALTER TABLE students ADD CONSTRAINT students_wa_identity_check CHECK (
  wa_waba_id IS NULL OR wa_user_id IS NOT NULL
);
CREATE UNIQUE INDEX students_wa_identity_key ON students (school_id, wa_waba_id, wa_user_id)
  WHERE wa_waba_id IS NOT NULL AND archived_at IS NULL;

ALTER TABLE messages
  ADD CONSTRAINT messages_claim_check CHECK (
    (claim_id IS NULL AND claimed_at IS NULL) OR
    (claim_id IS NOT NULL AND claimed_at IS NOT NULL AND status = 'queued')
  ),
  ADD CONSTRAINT messages_uncertain_check CHECK (
    uncertain_at IS NULL OR
    (status = 'queued' AND dispatch_started_at IS NOT NULL AND claim_id IS NULL)
  ),
  -- Only these rows can be sent. Rows from M4 and M5 keep their old types and stay undelivered.
  ADD CONSTRAINT messages_student_delivery_check CHECK (
    related_type IS NULL OR related_type NOT IN ('m7_tick', 'm7_payment', 'm7_admission') OR (
      direction = 'out' AND kind = 'template' AND
      num_nonnulls(student_id, template_name, params, related_id, send_after,
        recipient_digest, template_version, attempt_no) = 8 AND
      template_version > 0 AND attempt_no > 0 AND
      (attempt_no = 1) = (retry_of_id IS NULL) AND
      (attempt_no = 1) = (client_request_id IS NULL) AND
      (generation_id IS NOT NULL OR status = 'skipped') AND (
        (related_type = 'm7_tick' AND template_name IN ('lesson_completed', 'course_completed')) OR
        (related_type = 'm7_payment' AND template_name IN ('admission_receipt', 'payment_receipt')) OR
        (related_type = 'm7_admission' AND template_name = 'admission_welcome')
      )
    )
  ),
  ADD CONSTRAINT messages_owner_test_check CHECK (
    related_type IS DISTINCT FROM 'm7_owner_test' OR (
      direction = 'out' AND kind = 'text' AND
      num_nonnulls(student_id, template_name, params, retry_of_id, client_request_id) = 0 AND
      num_nonnulls(related_id, generation_id, body, send_after) = 4
    )
  );

-- Meta calls back with only its phone number ID. app_owner is still subject to forced
-- RLS, so this read exception covers just the exact ID set inside the function below.
CREATE POLICY whatsapp_lookup_account ON whatsapp_accounts FOR SELECT TO app_owner
  USING (phone_number_id = nullif(current_setting('app.whatsapp_lookup_phone', true), ''));

CREATE FUNCTION public.whatsapp_find_school(phone_id text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  previous_phone text := current_setting('app.whatsapp_lookup_phone', true);
  matched uuid;
BEGIN
  IF phone_id IS NULL OR phone_id = '' THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('app.whatsapp_lookup_phone', phone_id, true);
  SELECT a.school_id INTO matched FROM public.whatsapp_accounts AS a
    WHERE a.phone_number_id = phone_id AND a.generation_id IS NOT NULL
      AND a.status <> 'disconnected';
  PERFORM set_config('app.whatsapp_lookup_phone', coalesce(previous_phone, ''), true);
  RETURN matched;
END;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_find_school(text) FROM PUBLIC, app_admin;
GRANT EXECUTE ON FUNCTION public.whatsapp_find_school(text) TO app_user;

-- Validate all existing event kinds and the two WhatsApp alerts atomically.
ALTER TABLE push_events ADD CONSTRAINT push_events_allowed_kind CHECK (kind IN (
  'new_student', 'schedule_changed', 'schedule_failed', 'receipt_failed', 'report_failed',
  'message_failed', 'whatsapp_action_needed'));
ALTER TABLE push_events DROP CONSTRAINT push_events_kind_check;
ALTER TABLE push_events RENAME CONSTRAINT push_events_allowed_kind TO push_events_kind_check;
COMMIT;
