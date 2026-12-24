import { randomUUID } from "node:crypto";
import { templateNameSchema } from "@ds/shared/contract";
import { Pool } from "pg";
import type { Prisma } from "../src/generated/prisma/client.js";
import { type Tx, withSchool } from "../src/index.js";
import { tenantTables } from "./tables.js";

export { withSchool as asSchool };

export function makeReportExport(tx: Tx, schoolId: string, requestedBy: string) {
  return tx.reportExport.create({
    data: {
      schoolId,
      requestedBy,
      clientRequestId: randomUUID(),
      view: "monthly",
      period: "2026-04",
      format: "xlsx",
    },
  });
}

export async function resetTestDb(): Promise<void> {
  const connectionString = process.env.TEST_DATABASE_MIGRATE_URL;
  if (
    process.env.NODE_ENV !== "test" ||
    !connectionString ||
    new URL(connectionString).pathname !== "/driving_school_test"
  ) {
    throw new Error("resetTestDb requires the driving_school_test database");
  }
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  try {
    await pool.query(`TRUNCATE ${tenantTables.map((table) => `public."${table}"`).join(", ")}`);
  } finally {
    await pool.end();
  }
}

export function makeSchool(tx: Tx, name: string) {
  return tx.school.create({ data: { name, receiptPrefix: "TEST" } });
}

export function makeStudent(tx: Tx, schoolId: string, phoneE164: string, name = "Test student") {
  return tx.student.create({
    data: { schoolId, phoneE164, name, dob: new Date("2000-01-01T00:00:00Z") },
  });
}

export function makeEnrollment(
  tx: Tx,
  input: { schoolId: string; studentId: string; courseId: string; trainerId: string },
) {
  return tx.enrollment.create({
    data: {
      ...input,
      feePaise: 100_000,
      lessonsTotal: 25,
      slotStart: new Date("1970-01-01T07:00:00Z"),
      slotMinutes: 30,
      startDate: new Date("2026-12-08T00:00:00Z"),
      clientRequestId: randomUUID(),
    },
  });
}

const digest = "0".repeat(64);

export async function makeSignup(
  tx: Tx,
  schoolId: string,
  at: Date,
  data: Partial<Prisma.WhatsappAttemptUncheckedCreateInput> = {},
) {
  const owner = await tx.user.findFirstOrThrow({
    where: { role: "owner" },
    select: { id: true },
  });
  return tx.whatsappAttempt.create({
    data: {
      schoolId,
      ownerId: owner.id,
      sessionId: randomUUID(),
      clientRequestId: randomUUID(),
      kind: "signup",
      stage: "completed",
      stateHash: digest,
      inputDigest: digest,
      createdAt: at,
      expiresAt: at,
      completedAt: at,
      ...data,
    },
  });
}

/** A verified fake connection. Its three checks have passed unless `data` says otherwise. */
export async function makeWhatsapp(
  tx: Tx,
  schoolId: string,
  at: Date,
  data: Partial<Prisma.WhatsappAccountUncheckedCreateInput> = {},
) {
  const { id: generationId } = await makeSignup(tx, schoolId, at);
  await tx.whatsappTemplate.createMany({
    data: templateNameSchema.options.map((name) => ({
      schoolId,
      name,
      language: "en",
      version: 1,
      status: "approved" as const,
      createdAt: at,
    })),
  });
  return tx.whatsappAccount.create({
    data: {
      schoolId,
      generationId,
      driver: "fake",
      wabaId: `waba-${generationId}`,
      phoneNumberId: `phone-${generationId}`,
      displayName: "Demo Driving School",
      displayPhone: "+919999900000",
      businessTokenEnc: "v1.synthetic",
      status: "connected",
      billingStatus: "confirmed",
      testPassedAt: at,
      connectedAt: at,
      lastCheckedAt: at,
      createdAt: at,
      ...data,
    },
  });
}
