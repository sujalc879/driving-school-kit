BEGIN;

-- CreateTable
CREATE TABLE "report_exports" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "client_request_id" UUID NOT NULL,
    "view" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claim_id" UUID,
    "claimed_at" TIMESTAMPTZ(6),
    "as_of" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "file_key" TEXT,
    "sha256" TEXT,
    "version_id" TEXT,

    CONSTRAINT "report_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "report_exports_file_key_key" ON "report_exports"("file_key");

-- CreateIndex
CREATE INDEX "report_exports_school_id_requested_by_idx" ON "report_exports"("school_id", "requested_by");

-- CreateIndex
CREATE INDEX "report_exports_school_id_status_created_at_idx" ON "report_exports"("school_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "report_exports_school_id_expires_at_idx" ON "report_exports"("school_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "report_exports_school_id_id_key" ON "report_exports"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "report_exports_school_id_client_request_id_key" ON "report_exports"("school_id", "client_request_id");

-- AddForeignKey
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_school_id_requested_by_fkey" FOREIGN KEY ("school_id", "requested_by") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE report_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON report_exports TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON report_exports TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON report_exports TO app_user, app_admin;

ALTER TABLE report_exports
  ADD CONSTRAINT report_exports_request_check CHECK (
    format IN ('xlsx', 'pdf') AND (
      (view = 'monthly' AND period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') OR
      (view = 'quarterly' AND period ~ '^[0-9]{4}-[0-9]{2}-Q[1-4]$') OR
      (view = 'yearly' AND period ~ '^[0-9]{4}-[0-9]{2}$')
    )
  ),
  ADD CONSTRAINT report_exports_claim_check CHECK (
    (claim_id IS NULL AND claimed_at IS NULL) OR
    (status = 'pending' AND claim_id IS NOT NULL AND claimed_at IS NOT NULL)
  ),
  ADD CONSTRAINT report_exports_file_check CHECK (
    (deleted_at IS NULL OR status IN ('expired','failed')) AND (
      (status IN ('pending','failed') AND
        num_nonnulls(file_key,sha256,as_of,published_at,expires_at,version_id) = 0)
      OR
      (status IN ('ready','expired') AND
        num_nonnulls(file_key,sha256,as_of,published_at,expires_at) = 5 AND
        file_key = 'schools/' || school_id::text || '/exports/' || id::text || '.' || format AND
        sha256 ~ '^[a-f0-9]{64}$' AND
        expires_at = published_at + interval '24 hours')
    )
  );

-- Validate all existing event kinds and the new failure notification atomically.
ALTER TABLE push_events ADD CONSTRAINT push_events_allowed_kind
  CHECK (kind IN ('new_student','schedule_changed','schedule_failed','receipt_failed','report_failed'));
ALTER TABLE push_events DROP CONSTRAINT push_events_kind_check;
ALTER TABLE push_events RENAME CONSTRAINT push_events_allowed_kind TO push_events_kind_check;
COMMIT;
