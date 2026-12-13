BEGIN;

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('admin', 'owner', 'trainer');

-- CreateEnum
CREATE TYPE "platform" AS ENUM ('web', 'android', 'ios');

-- CreateEnum
CREATE TYPE "plan_status" AS ENUM ('trial', 'active', 'expired', 'suspended');

-- CreateEnum
CREATE TYPE "whatsapp_account_status" AS ENUM ('connecting', 'connected', 'action_needed', 'disconnected');

-- CreateEnum
CREATE TYPE "whatsapp_template_status" AS ENUM ('pending', 'approved', 'rejected', 'paused', 'disabled');

-- CreateEnum
CREATE TYPE "enrollment_status" AS ENUM ('active', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "class_status" AS ENUM ('scheduled', 'completed', 'absent', 'cancelled', 'needs_attention');

-- CreateEnum
CREATE TYPE "cancel_cause" AS ENUM ('manual', 'trainer_unavailable', 'course_completed', 'holiday');

-- CreateEnum
CREATE TYPE "payment_mode" AS ENUM ('cash', 'upi');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('valid', 'void');

-- CreateEnum
CREATE TYPE "receipt_kind" AS ENUM ('original', 'void');

-- CreateEnum
CREATE TYPE "render_status" AS ENUM ('pending', 'ready', 'failed');

-- CreateEnum
CREATE TYPE "message_direction" AS ENUM ('in', 'out');

-- CreateEnum
CREATE TYPE "message_kind" AS ENUM ('template', 'text', 'system');

-- CreateEnum
CREATE TYPE "message_status" AS ENUM ('queued', 'skipped', 'sent', 'delivered', 'read', 'failed');

-- CreateTable
CREATE TABLE "schools" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "phone_e164" TEXT,
    "logo_key" TEXT,
    "receipt_prefix" TEXT NOT NULL,
    "working_days" SMALLINT[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::SMALLINT[],
    "plan_status" "plan_status" NOT NULL DEFAULT 'trial',
    "plan_expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "school_id" UUID,
    "role" "user_role" NOT NULL,
    "name" TEXT NOT NULL,
    "phone_e164" TEXT,
    "email" TEXT,
    "password_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "totp_secret_enc" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "school_id" UUID,
    "platform" "platform" NOT NULL,
    "refresh_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "platform" "platform" NOT NULL,
    "expo_push_token" TEXT NOT NULL,
    "app_version" TEXT NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_accounts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "waba_id" TEXT,
    "phone_number_id" TEXT,
    "display_phone" TEXT,
    "display_name" TEXT,
    "business_token_enc" TEXT,
    "is_coexistence" BOOLEAN NOT NULL DEFAULT false,
    "status" "whatsapp_account_status" NOT NULL DEFAULT 'disconnected',
    "status_reason" TEXT,
    "quality_rating" TEXT,
    "connected_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_templates" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "meta_template_id" TEXT,
    "status" "whatsapp_template_status" NOT NULL DEFAULT 'pending',
    "reject_reason" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "fee_paise" INTEGER NOT NULL,
    "class_minutes" INTEGER NOT NULL DEFAULT 30,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_lessons" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone_e164" TEXT NOT NULL,
    "wa_user_id" TEXT,
    "dob" DATE NOT NULL,
    "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false,
    "opt_in_at" TIMESTAMPTZ(6),
    "opted_out_at" TIMESTAMPTZ(6),
    "guardian_name" TEXT,
    "guardian_phone_e164" TEXT,
    "guardian_consent_at" TIMESTAMPTZ(6),
    "address" TEXT,
    "extra" JSONB NOT NULL DEFAULT '{}',
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "fee_paise" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL DEFAULT 0,
    "lessons_total" INTEGER NOT NULL,
    "slot_start" TIME(0) NOT NULL,
    "slot_minutes" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "status" "enrollment_status" NOT NULL DEFAULT 'active',
    "client_request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollment_lessons" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "completed_at" TIMESTAMPTZ(6),
    "completed_by" UUID,
    "session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrollment_lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_sessions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "generated_for" DATE,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "class_status" NOT NULL DEFAULT 'scheduled',
    "moved_from" TIMESTAMPTZ(6),
    "reason" TEXT,
    "cancel_cause" "cancel_cause",
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_holidays" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "mode" "payment_mode" NOT NULL,
    "upi_ref" TEXT,
    "paid_on" DATE NOT NULL,
    "note" TEXT,
    "recorded_by" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "status" "payment_status" NOT NULL DEFAULT 'valid',
    "void_reason" TEXT,
    "voided_at" TIMESTAMPTZ(6),
    "client_request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_counters" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "school_id" UUID NOT NULL,
    "fy" TEXT NOT NULL,
    "last_no" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_files" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "kind" "receipt_kind" NOT NULL,
    "pdf_key" TEXT,
    "sha256" TEXT,
    "render_status" "render_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID,
    "direction" "message_direction" NOT NULL,
    "kind" "message_kind" NOT NULL,
    "template_name" TEXT,
    "params" JSONB,
    "body" TEXT,
    "related_type" TEXT,
    "related_id" UUID,
    "idempotency_key" TEXT,
    "wa_message_id" TEXT,
    "wa_user_id" TEXT,
    "status" "message_status" NOT NULL,
    "skip_reason" TEXT,
    "error_code" TEXT,
    "send_after" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "schools_plan_status_plan_expires_at_idx" ON "schools"("plan_status", "plan_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_e164_key" ON "users"("phone_e164");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_school_id_role_is_active_idx" ON "users"("school_id", "role", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "users_school_id_id_key" ON "users"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_hash_key" ON "auth_sessions"("refresh_hash");

-- CreateIndex
CREATE INDEX "auth_sessions_school_id_user_id_idx" ON "auth_sessions"("school_id", "user_id");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_revoked_at_idx" ON "auth_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_school_id_id_key" ON "auth_sessions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_expo_push_token_key" ON "device_tokens"("expo_push_token");

-- CreateIndex
CREATE INDEX "device_tokens_school_id_user_id_idx" ON "device_tokens"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_school_id_id_key" ON "device_tokens"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_school_id_key" ON "whatsapp_accounts"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_phone_number_id_key" ON "whatsapp_accounts"("phone_number_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_school_id_id_key" ON "whatsapp_accounts"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_templates_school_id_id_key" ON "whatsapp_templates"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_templates_school_id_name_language_key" ON "whatsapp_templates"("school_id", "name", "language");

-- CreateIndex
CREATE INDEX "courses_school_id_is_active_idx" ON "courses"("school_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "courses_school_id_id_key" ON "courses"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "course_lessons_school_id_id_key" ON "course_lessons"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "course_lessons_school_id_course_id_seq_key" ON "course_lessons"("school_id", "course_id", "seq");

-- CreateIndex
CREATE INDEX "students_school_id_wa_user_id_idx" ON "students"("school_id", "wa_user_id");

-- CreateIndex
CREATE INDEX "students_school_id_archived_at_name_idx" ON "students"("school_id", "archived_at", "name");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_id_key" ON "students"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_phone_e164_key" ON "students"("school_id", "phone_e164");

-- CreateIndex
CREATE INDEX "enrollments_school_id_student_id_idx" ON "enrollments"("school_id", "student_id");

-- CreateIndex
CREATE INDEX "enrollments_school_id_course_id_idx" ON "enrollments"("school_id", "course_id");

-- CreateIndex
CREATE INDEX "enrollments_school_id_trainer_id_status_idx" ON "enrollments"("school_id", "trainer_id", "status");

-- CreateIndex
CREATE INDEX "enrollments_school_id_status_idx" ON "enrollments"("school_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_school_id_id_key" ON "enrollments"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_school_id_client_request_id_key" ON "enrollments"("school_id", "client_request_id");

-- CreateIndex
CREATE INDEX "enrollment_lessons_school_id_completed_by_idx" ON "enrollment_lessons"("school_id", "completed_by");

-- CreateIndex
CREATE INDEX "enrollment_lessons_school_id_enrollment_id_session_id_idx" ON "enrollment_lessons"("school_id", "enrollment_id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_lessons_school_id_id_key" ON "enrollment_lessons"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_lessons_school_id_enrollment_id_seq_key" ON "enrollment_lessons"("school_id", "enrollment_id", "seq");

-- CreateIndex
CREATE INDEX "class_sessions_school_id_starts_at_idx" ON "class_sessions"("school_id", "starts_at");

-- CreateIndex
CREATE INDEX "class_sessions_school_id_trainer_id_starts_at_idx" ON "class_sessions"("school_id", "trainer_id", "starts_at");

-- CreateIndex
CREATE INDEX "class_sessions_school_id_changed_by_idx" ON "class_sessions"("school_id", "changed_by");

-- CreateIndex
CREATE UNIQUE INDEX "class_sessions_school_id_id_key" ON "class_sessions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "class_sessions_school_id_enrollment_id_id_key" ON "class_sessions"("school_id", "enrollment_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "school_holidays_school_id_id_key" ON "school_holidays"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "school_holidays_school_id_date_key" ON "school_holidays"("school_id", "date");

-- CreateIndex
CREATE INDEX "payments_school_id_enrollment_id_idx" ON "payments"("school_id", "enrollment_id");

-- CreateIndex
CREATE INDEX "payments_school_id_recorded_by_idx" ON "payments"("school_id", "recorded_by");

-- CreateIndex
CREATE INDEX "payments_school_id_paid_on_idx" ON "payments"("school_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "payments_school_id_id_key" ON "payments"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_school_id_receipt_no_key" ON "payments"("school_id", "receipt_no");

-- CreateIndex
CREATE UNIQUE INDEX "payments_school_id_client_request_id_key" ON "payments"("school_id", "client_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_counters_school_id_id_key" ON "receipt_counters"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_counters_school_id_fy_key" ON "receipt_counters"("school_id", "fy");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_files_pdf_key_key" ON "receipt_files"("pdf_key");

-- CreateIndex
CREATE INDEX "receipt_files_school_id_render_status_created_at_idx" ON "receipt_files"("school_id", "render_status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_files_school_id_id_key" ON "receipt_files"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_files_school_id_payment_id_kind_key" ON "receipt_files"("school_id", "payment_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "messages_idempotency_key_key" ON "messages"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "messages_wa_message_id_key" ON "messages"("wa_message_id");

-- CreateIndex
CREATE INDEX "messages_school_id_student_id_created_at_idx" ON "messages"("school_id", "student_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_school_id_status_send_after_idx" ON "messages"("school_id", "status", "send_after");

-- CreateIndex
CREATE INDEX "messages_school_id_related_type_related_id_idx" ON "messages"("school_id", "related_type", "related_id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_school_id_id_key" ON "messages"("school_id", "id");

-- CreateIndex
CREATE INDEX "audit_log_school_id_at_idx" ON "audit_log"("school_id", "at");

-- CreateIndex
CREATE INDEX "audit_log_school_id_entity_entity_id_idx" ON "audit_log"("school_id", "entity", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "audit_log_school_id_id_key" ON "audit_log"("school_id", "id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_accounts" ADD CONSTRAINT "whatsapp_accounts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_lessons" ADD CONSTRAINT "course_lessons_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_lessons" ADD CONSTRAINT "course_lessons_school_id_course_id_fkey" FOREIGN KEY ("school_id", "course_id") REFERENCES "courses"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_school_id_course_id_fkey" FOREIGN KEY ("school_id", "course_id") REFERENCES "courses"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_school_id_trainer_id_fkey" FOREIGN KEY ("school_id", "trainer_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_lessons" ADD CONSTRAINT "enrollment_lessons_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_lessons" ADD CONSTRAINT "enrollment_lessons_school_id_enrollment_id_fkey" FOREIGN KEY ("school_id", "enrollment_id") REFERENCES "enrollments"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_lessons" ADD CONSTRAINT "enrollment_lessons_school_id_completed_by_fkey" FOREIGN KEY ("school_id", "completed_by") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_lessons" ADD CONSTRAINT "enrollment_lessons_school_id_enrollment_id_session_id_fkey" FOREIGN KEY ("school_id", "enrollment_id", "session_id") REFERENCES "class_sessions"("school_id", "enrollment_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_school_id_enrollment_id_fkey" FOREIGN KEY ("school_id", "enrollment_id") REFERENCES "enrollments"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_school_id_trainer_id_fkey" FOREIGN KEY ("school_id", "trainer_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_school_id_changed_by_fkey" FOREIGN KEY ("school_id", "changed_by") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_holidays" ADD CONSTRAINT "school_holidays_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_enrollment_id_fkey" FOREIGN KEY ("school_id", "enrollment_id") REFERENCES "enrollments"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_recorded_by_fkey" FOREIGN KEY ("school_id", "recorded_by") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_counters" ADD CONSTRAINT "receipt_counters_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_files" ADD CONSTRAINT "receipt_files_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_files" ADD CONSTRAINT "receipt_files_school_id_payment_id_fkey" FOREIGN KEY ("school_id", "payment_id") REFERENCES "payments"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON schools TO app_user
  USING (id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON schools TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON schools TO app_user, app_admin;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON users TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON users TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON users TO app_user, app_admin;

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON auth_sessions TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON auth_sessions TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_sessions TO app_user, app_admin;

ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON device_tokens TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON device_tokens TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON device_tokens TO app_user, app_admin;

ALTER TABLE whatsapp_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON whatsapp_accounts TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON whatsapp_accounts TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_accounts TO app_user, app_admin;

ALTER TABLE whatsapp_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON whatsapp_templates TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON whatsapp_templates TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_templates TO app_user, app_admin;

ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON courses TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON courses TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON courses TO app_user, app_admin;

ALTER TABLE course_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_lessons FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON course_lessons TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON course_lessons TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON course_lessons TO app_user, app_admin;

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE students FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON students TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON students TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON students TO app_user, app_admin;

ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON enrollments TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON enrollments TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON enrollments TO app_user, app_admin;

ALTER TABLE enrollment_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment_lessons FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON enrollment_lessons TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON enrollment_lessons TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON enrollment_lessons TO app_user, app_admin;

ALTER TABLE class_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON class_sessions TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON class_sessions TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON class_sessions TO app_user, app_admin;

ALTER TABLE school_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_holidays FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON school_holidays TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON school_holidays TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON school_holidays TO app_user, app_admin;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payments TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON payments TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON payments TO app_user, app_admin;

ALTER TABLE receipt_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON receipt_counters TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON receipt_counters TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON receipt_counters TO app_user, app_admin;

ALTER TABLE receipt_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON receipt_files TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON receipt_files TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON receipt_files TO app_user, app_admin;

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON messages TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON messages TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON messages TO app_user, app_admin;

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON audit_log TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON audit_log TO app_user, app_admin;

-- Tenant scope and identity invariants that Prisma cannot express.
ALTER TABLE schools
  ALTER COLUMN working_days SET NOT NULL,
  ADD CONSTRAINT schools_working_days_check CHECK (
    cardinality(working_days) BETWEEN 1 AND 7
    AND working_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]
    AND array_position(working_days, NULL) IS NULL
  );

ALTER TABLE users
  ADD CONSTRAINT users_role_school_check CHECK ((role = 'admin') = (school_id IS NULL)),
  ADD CONSTRAINT users_login_identity_check CHECK (
    (role <> 'admin' OR email IS NOT NULL)
    AND (role <> 'trainer' OR phone_e164 IS NOT NULL)
    AND (email IS NOT NULL OR phone_e164 IS NOT NULL)
    AND (email IS NULL OR (email <> '' AND email = lower(btrim(email))))
    AND (totp_secret_enc IS NULL OR role = 'admin')
  );

CREATE UNIQUE INDEX users_one_owner_per_school ON users (school_id) WHERE role = 'owner';

-- For a null school_id the composite FK is skipped, so use the separate user_id
-- FK for existence and require that it actually points at a platform admin.
CREATE FUNCTION public.check_platform_auth_session()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.school_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM public.users AS u WHERE u.id = NEW.user_id AND u.school_id IS NULL
  ) THEN
    RAISE EXCEPTION 'A platform session requires an admin user' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER auth_sessions_platform_user_check
BEFORE INSERT OR UPDATE OF school_id, user_id ON auth_sessions
FOR EACH ROW EXECUTE FUNCTION public.check_platform_auth_session();

CREATE FUNCTION public.keep_user_scope()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.school_id IS DISTINCT FROM OLD.school_id OR NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'A user cannot change school or role' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_keep_scope
BEFORE UPDATE OF school_id, role ON users
FOR EACH ROW EXECUTE FUNCTION public.keep_user_scope();

-- app_owner is still subject to forced RLS. This read exception is limited to
-- the exact login set inside auth_find_user. Its transaction-local setting is
-- restored on success; an error rolls the statement back.
CREATE POLICY auth_lookup_user ON users FOR SELECT TO app_owner
  USING (
    email = nullif(current_setting('app.auth_lookup_login', true), '')
    OR phone_e164 = nullif(current_setting('app.auth_lookup_login', true), '')
  );

CREATE FUNCTION public.auth_find_user(login text)
RETURNS TABLE (
  id uuid, school_id uuid, role public.user_role, password_hash text,
  is_active boolean, must_change_password boolean, totp_secret_enc text
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  normalized text := lower(btrim(login));
  previous_login text := current_setting('app.auth_lookup_login', true);
BEGIN
  IF normalized IS NULL OR normalized = '' THEN
    RETURN;
  END IF;
  PERFORM set_config('app.auth_lookup_login', normalized, true);
  RETURN QUERY
    SELECT u.id, u.school_id, u.role, u.password_hash,
           u.is_active, u.must_change_password, u.totp_secret_enc
    FROM public.users AS u
    WHERE CASE WHEN left(normalized, 1) = '+' THEN u.phone_e164 = normalized
               ELSE u.email = normalized
          END;
  PERFORM set_config('app.auth_lookup_login', coalesce(previous_login, ''), true);
END;
$$;

REVOKE ALL ON FUNCTION public.auth_find_user(text) FROM PUBLIC, app_admin;
GRANT EXECUTE ON FUNCTION public.auth_find_user(text) TO app_user;

ALTER TABLE courses
  ADD CONSTRAINT courses_fee_check CHECK (fee_paise >= 0),
  ADD CONSTRAINT courses_class_minutes_check CHECK (class_minutes > 0);

ALTER TABLE course_lessons
  ADD CONSTRAINT course_lessons_seq_check CHECK (seq > 0);

ALTER TABLE enrollments
  ADD CONSTRAINT enrollments_fee_check CHECK (fee_paise >= 0 AND discount_paise BETWEEN 0 AND fee_paise),
  ADD CONSTRAINT enrollments_lessons_total_check CHECK (lessons_total > 0),
  ADD CONSTRAINT enrollments_slot_minutes_check CHECK (slot_minutes > 0);

ALTER TABLE enrollment_lessons
  ADD CONSTRAINT enrollment_lessons_seq_check CHECK (seq > 0);

ALTER TABLE class_sessions
  ADD CONSTRAINT class_sessions_time_check CHECK (ends_at > starts_at);

CREATE UNIQUE INDEX class_sessions_generated_date_key
  ON class_sessions (enrollment_id, generated_for) WHERE generated_for IS NOT NULL;

CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE class_sessions ADD CONSTRAINT no_trainer_overlap
  EXCLUDE USING gist (trainer_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status IN ('scheduled', 'completed'));

ALTER TABLE payments
  ADD CONSTRAINT payments_amount_check CHECK (amount_paise > 0),
  ADD CONSTRAINT payments_void_details_check CHECK (
    (status = 'valid' AND voided_at IS NULL AND void_reason IS NULL)
    OR (status = 'void' AND voided_at IS NOT NULL AND nullif(btrim(void_reason), '') IS NOT NULL)
  );

CREATE FUNCTION public.keep_payment_history()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'valid' AND NEW.status = 'void'
      AND (to_jsonb(NEW) - ARRAY['status', 'void_reason', 'voided_at'])
        = (to_jsonb(OLD) - ARRAY['status', 'void_reason', 'voided_at']) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Payments can only be voided' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER payments_keep_history
BEFORE UPDATE OR DELETE ON payments
FOR EACH ROW EXECUTE FUNCTION public.keep_payment_history();

ALTER TABLE receipt_counters
  ADD CONSTRAINT receipt_counters_last_no_check CHECK (last_no > 0);

ALTER TABLE receipt_files
  ADD CONSTRAINT receipt_files_ready_check CHECK (
    render_status <> 'ready' OR (pdf_key IS NOT NULL AND sha256 IS NOT NULL)
  );

ALTER TABLE messages
  ADD CONSTRAINT messages_outbound_key_check CHECK (
    direction <> 'out' OR nullif(btrim(idempotency_key), '') IS NOT NULL
  );

-- An audit row preserves its historical actor even when the identity is subsequently removed.
CREATE FUNCTION public.check_audit_actor() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.actor_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.users AS u
    WHERE u.id = NEW.actor_id AND (u.school_id = NEW.school_id OR u.role = 'admin')
  ) THEN
    RAISE EXCEPTION 'Unknown audit actor for this school' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER audit_log_check_actor BEFORE INSERT OR UPDATE OF actor_id, school_id ON audit_log
FOR EACH ROW EXECUTE FUNCTION public.check_audit_actor();

-- Keep the issued file key and checksum that establish receipt history.
CREATE FUNCTION public.keep_ready_receipt_file() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.render_status = 'ready' THEN
    RAISE EXCEPTION 'Issued receipt files are immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER receipt_files_keep_ready BEFORE UPDATE OR DELETE ON receipt_files
FOR EACH ROW EXECUTE FUNCTION public.keep_ready_receipt_file();

DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM app_user, app_admin;
  END IF;
END;
$$;

COMMIT;
