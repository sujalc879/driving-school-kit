-- AlterTable
ALTER TABLE "enrollment_lessons" ADD COLUMN     "active_tick_id" UUID;

-- CreateTable
CREATE TABLE "enrollment_slot_changes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrollment_id" UUID NOT NULL,
    "effective_on" DATE NOT NULL,
    "slot_start" TIME(0) NOT NULL,
    "changed_by" UUID NOT NULL,

    CONSTRAINT "enrollment_slot_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_events" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recipient_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "claimed_at" TIMESTAMPTZ(6),
    "recorded_at" TIMESTAMPTZ(6),

    CONSTRAINT "push_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "enrollment_slot_changes_school_id_changed_by_idx" ON "enrollment_slot_changes"("school_id", "changed_by");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_slot_changes_school_id_enrollment_id_effective_o_key" ON "enrollment_slot_changes"("school_id", "enrollment_id", "effective_on");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_slot_changes_school_id_id_key" ON "enrollment_slot_changes"("school_id", "id");

-- CreateIndex
CREATE INDEX "push_events_school_id_recipient_id_idx" ON "push_events"("school_id", "recipient_id");

-- CreateIndex
CREATE INDEX "push_events_school_id_status_created_at_idx" ON "push_events"("school_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "push_events_school_id_source_id_recipient_id_kind_key" ON "push_events"("school_id", "source_id", "recipient_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "push_events_school_id_id_key" ON "push_events"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_lessons_school_id_active_tick_id_key" ON "enrollment_lessons"("school_id", "active_tick_id");

-- AddForeignKey
ALTER TABLE "enrollment_lessons" ADD CONSTRAINT "enrollment_lessons_school_id_active_tick_id_fkey" FOREIGN KEY ("school_id", "active_tick_id") REFERENCES "audit_log"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_slot_changes" ADD CONSTRAINT "enrollment_slot_changes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_slot_changes" ADD CONSTRAINT "enrollment_slot_changes_school_id_enrollment_id_fkey" FOREIGN KEY ("school_id", "enrollment_id") REFERENCES "enrollments"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_slot_changes" ADD CONSTRAINT "enrollment_slot_changes_school_id_changed_by_fkey" FOREIGN KEY ("school_id", "changed_by") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_events" ADD CONSTRAINT "push_events_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_events" ADD CONSTRAINT "push_events_school_id_recipient_id_fkey" FOREIGN KEY ("school_id", "recipient_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_events" ADD CONSTRAINT "push_events_school_id_source_id_fkey" FOREIGN KEY ("school_id", "source_id") REFERENCES "audit_log"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE enrollment_slot_changes ADD CHECK (slot_start < time '24:00' AND extract(epoch FROM slot_start)::integer % 900 = 0);
ALTER TABLE push_events ADD CHECK (kind IN ('new_student','schedule_changed','schedule_failed')),
 ADD CHECK (status IN ('pending','processing','recorded','failed','skipped'));
   ALTER TABLE enrollment_slot_changes ENABLE ROW LEVEL SECURITY;
   ALTER TABLE enrollment_slot_changes FORCE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON enrollment_slot_changes TO app_user
     USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
     WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
   CREATE POLICY platform_access ON enrollment_slot_changes TO app_admin USING (true) WITH CHECK (true);
   GRANT SELECT, INSERT, UPDATE, DELETE ON enrollment_slot_changes TO app_user, app_admin;
   ALTER TABLE push_events ENABLE ROW LEVEL SECURITY;
   ALTER TABLE push_events FORCE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON push_events TO app_user
     USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
     WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
   CREATE POLICY platform_access ON push_events TO app_admin USING (true) WITH CHECK (true);
   GRANT SELECT, INSERT, UPDATE, DELETE ON push_events TO app_user, app_admin;
