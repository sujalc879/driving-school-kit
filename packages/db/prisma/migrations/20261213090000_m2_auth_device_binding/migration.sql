BEGIN;

ALTER TABLE "users" ADD COLUMN "totp_last_step" BIGINT;
ALTER TABLE "users" ADD CONSTRAINT "users_totp_last_step_check"
  CHECK ("totp_last_step" IS NULL OR ("role" = 'admin' AND "totp_last_step" >= 0));

ALTER TABLE "device_tokens" ADD COLUMN "session_id" UUID;

CREATE UNIQUE INDEX "auth_sessions_school_id_user_id_id_key"
  ON "auth_sessions"("school_id", "user_id", "id");
CREATE INDEX "device_tokens_school_id_user_id_session_id_idx"
  ON "device_tokens"("school_id", "user_id", "session_id");

ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_school_id_user_id_session_id_fkey"
  FOREIGN KEY ("school_id", "user_id", "session_id")
  REFERENCES "auth_sessions"("school_id", "user_id", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

COMMIT;
