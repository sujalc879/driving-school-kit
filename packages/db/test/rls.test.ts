import { randomUUID } from "node:crypto";
import { verify } from "@node-rs/argon2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoPassword, seedDemo } from "../seed/demo.js";
import { withUnscopedUser } from "../src/client.js";
import { Prisma } from "../src/generated/prisma/client.js";
import {
  disconnectDatabase,
  findUserForLogin,
  isClientRequestConflict,
  mapDatabaseError,
  type Tx,
  takeReceiptNumber,
  withPlatform,
  withSchool,
} from "../src/index.js";
import {
  makeEnrollment,
  makeReportExport,
  makeSchool,
  makeStudent,
  makeWhatsapp,
  resetTestDb,
} from "./helpers.js";
import { tenantTables } from "./tables.js";

const instant = new Date("2026-12-08T01:30:00Z");
const end = new Date("2026-12-08T02:00:00Z");
const sessionDate = new Date("2026-12-08T00:00:00Z");
let schoolA: string;
let schoolB: string;
let adminId: string;

async function seedRlsRows(schoolId: string) {
  await withSchool(schoolId, async (tx) => {
    const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
    await makeReportExport(tx, schoolId, owner.id);
    const trainer = await tx.user.findFirstOrThrow({ where: { role: "trainer" } });
    const enrollment = await tx.enrollment.findFirstOrThrow({ where: { trainerId: trainer.id } });
    await tx.enrollmentSlotChange.create({
      data: {
        schoolId,
        enrollmentId: enrollment.id,
        changedBy: trainer.id,
        effectiveOn: sessionDate,
        slotStart: enrollment.slotStart,
      },
    });
    const source = await tx.auditLog.findFirstOrThrow();
    await tx.pushEvent.create({
      data: { schoolId, recipientId: trainer.id, sourceId: source.id, kind: "schedule_changed" },
    });
    await tx.authSession.create({
      data: {
        schoolId,
        userId: trainer.id,
        platform: "android",
        refreshHash: `test-session-${schoolId}`,
        expiresAt: end,
      },
    });
    await tx.deviceToken.create({
      data: {
        schoolId,
        userId: trainer.id,
        platform: "android",
        expoPushToken: `fake-token-${schoolId}`,
        appVersion: "0.0.0",
      },
    });
    const account = await makeWhatsapp(tx, schoolId, instant);
    await tx.whatsappCallback.create({
      data: {
        schoolId,
        accountId: account.id,
        generationId: account.generationId ?? "",
        eventKey: `message:${schoolId}`,
        kind: "message",
        payloadEnc: "v1.synthetic",
      },
    });
    await tx.classSession.create({
      data: {
        schoolId,
        enrollmentId: enrollment.id,
        trainerId: trainer.id,
        generatedFor: sessionDate,
        startsAt: instant,
        endsAt: end,
      },
    });
    await tx.message.create({
      data: {
        schoolId,
        studentId: enrollment.studentId,
        direction: "out",
        kind: "template",
        status: "skipped",
        skipReason: "whatsapp_not_connected",
        idempotencyKey: `test-lesson:${enrollment.id}`,
      },
    });
  });
}

beforeAll(async () => {
  await resetTestDb();
  await seedDemo();
  const result = await withPlatform(async (tx) => {
    const schoolA = await tx.school.findFirstOrThrow({
      where: { name: { startsWith: "Deccan Demo" } },
    });
    const schoolB = await tx.school.findFirstOrThrow({
      where: { name: { startsWith: "Konkan Demo" } },
    });
    const admin = await tx.user.findUniqueOrThrow({ where: { email: "admin@example.test" } });
    await tx.authSession.create({
      data: {
        userId: admin.id,
        platform: "web",
        refreshHash: "test-admin-session",
        expiresAt: end,
      },
    });
    return [schoolA.id, schoolB.id, admin.id] as const;
  });
  [schoolA, schoolB, adminId] = result;
  await seedRlsRows(schoolA);
  await seedRlsRows(schoolB);
}, 20_000);

afterAll(async () => {
  try {
    await resetTestDb();
  } finally {
    await disconnectDatabase();
  }
});

it("loads checklist relations in one school transaction without pg's deprecated query queue", async () => {
  const warnings: string[] = [];
  const onWarning = (warning: Error) => {
    if (warning.message.includes("Calling client.query() when the client is already executing"))
      warnings.push(warning.message);
  };
  process.on("warning", onWarning);
  try {
    // Prisma starts sibling relation reads together on the transaction's connection.
    for (const schoolId of [schoolA, schoolB]) {
      const scope = { select: { schoolId: true } };
      const row = await withSchool(schoolId, (tx) =>
        tx.enrollment.findFirstOrThrow({
          where: { sessions: { some: {} } },
          select: { student: scope, trainer: scope, sessions: scope, slotChanges: scope },
        }),
      );
      expect(row).toEqual({
        student: { schoolId },
        trainer: { schoolId },
        sessions: [{ schoolId }],
        slotChanges: [{ schoolId }],
      });
    }
    expect(warnings).toEqual([]);
  } finally {
    process.off("warning", onWarning);
  }
});

it("restricts export owners, file state and claim pairs", async () => {
  const foreign = await withSchool(schoolB, (tx) =>
    tx.user.findFirstOrThrow({ where: { role: "owner" } }),
  );
  await expect(
    withSchool(schoolA, (tx) => makeReportExport(tx, schoolA, foreign.id)),
  ).rejects.toMatchObject({ code: "P2003" });
  const row = await withSchool(schoolA, (tx) => tx.reportExport.findFirstOrThrow());
  for (const data of [
    { claimId: randomUUID() },
    { claimedAt: instant },
    { status: "ready" },
    { status: "expired" },
    { status: "unknown" },
    { period: "2026-13" },
    { format: "xls" },
    { deletedAt: instant },
  ]) {
    await expect(
      withSchool(schoolA, (tx) => tx.reportExport.update({ where: { id: row.id }, data })),
    ).rejects.toThrow(/check constraint|report_exports_.*_check/i);
  }
});

describe("tenant table policies", () => {
  it.each(tenantTables)(
    "%s filters unscoped reads and cross-school reads and writes",
    async (table) => {
      // These identifiers come from the fixed schema table inventory above.
      const tableName = Prisma.raw(`public."${table}"`);
      const scope = Prisma.raw(table === "schools" ? "id" : "school_id");

      const count = async (tx: Tx, schoolId?: string) => {
        const where = schoolId ? Prisma.sql`WHERE ${scope} = ${schoolId}::uuid` : Prisma.empty;
        const [result] = await tx.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total FROM ${tableName} ${where}
      `;
        return result?.total;
      };

      const [foreign] = await withPlatform(
        (tx) =>
          tx.$queryRaw<{ data: Prisma.JsonObject }[]>`
        SELECT to_jsonb(row) AS data FROM ${tableName} row WHERE ${scope} = ${schoolB}::uuid LIMIT 1
      `,
      );
      if (!foreign) throw new Error(`Missing School B fixture for ${table}`);
      // A system audit event has no actor. This isolates the RLS check from the
      // separate trigger that rejects a foreign actor before RLS runs.
      const row = table === "audit_log" ? { ...foreign.data, actor_id: null } : foreign.data;
      expect(await withSchool(schoolB, (tx) => count(tx))).toBeGreaterThan(0);
      expect(await withUnscopedUser((tx) => count(tx))).toBe(0);
      await withSchool(schoolA, async (tx) => {
        expect(await count(tx, schoolA)).toBeGreaterThan(0);
        expect(await count(tx, schoolB)).toBe(0);
        expect(
          await tx.$executeRaw`
        UPDATE ${tableName} SET id = id WHERE ${scope} = ${schoolB}::uuid
      `,
        ).toBe(0);
        expect(
          await tx.$executeRaw`
        DELETE FROM ${tableName} WHERE ${scope} = ${schoolB}::uuid
      `,
        ).toBe(0);
      });
      const insert = withSchool(
        schoolA,
        (tx) =>
          tx.$executeRaw`
        INSERT INTO ${tableName}
        SELECT (jsonb_populate_record(NULL::${tableName}, ${JSON.stringify(row)}::jsonb)).*
      `,
      );
      await expect(
        insert.catch((error) => {
          throw mapDatabaseError(error) ?? error;
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    },
  );
});

it("uses composite relations to reject another school's student", async () => {
  const other = await withSchool(schoolB, (tx) => tx.student.findFirstOrThrow());
  await expect(
    withSchool(schoolA, async (tx) => {
      const local = await tx.enrollment.findFirstOrThrow();
      await makeEnrollment(tx, {
        schoolId: schoolA,
        studentId: other.id,
        trainerId: local.trainerId,
        courseId: local.courseId,
      });
    }),
  ).rejects.toMatchObject({ code: "P2003" });
});

it("does not retain tenant context after an error or a committed transaction", async () => {
  await expect(
    withSchool(schoolA, async () => {
      throw new Error("roll back");
    }),
  ).rejects.toThrow("roll back");
  expect(await withSchool(schoolB, (tx) => tx.student.count())).toBe(6);
  expect(await withUnscopedUser((tx) => tx.student.count())).toBe(0);
  expect(() => withSchool("invalid", (tx) => tx.student.count())).toThrow("Expected a school UUID");
});

it("finds exact logins before tenant context and keeps platform rows out of tenant reads", async () => {
  const owner = await findUserForLogin("  OWNER1@example.test  ");
  expect(owner).toMatchObject({ schoolId: schoolA, role: "owner", isActive: true });
  expect(await verify(owner?.passwordHash ?? "", demoPassword)).toBe(true);
  expect(await findUserForLogin("+919999910010")).toMatchObject({
    schoolId: schoolA,
    role: "trainer",
  });
  expect(await findUserForLogin("admin@example.test")).toMatchObject({
    id: adminId,
    schoolId: null,
    role: "admin",
  });
  expect(await findUserForLogin("owner%")).toBeNull();
  expect(await withUnscopedUser((tx) => tx.user.count())).toBe(0);
  expect(
    await withSchool(schoolA, (tx) => tx.user.findUnique({ where: { id: adminId } })),
  ).toBeNull();
  expect(
    await withSchool(schoolA, (tx) => tx.authSession.count({ where: { userId: adminId } })),
  ).toBe(0);
});

it("rejects a platform-scoped session for a school user", async () => {
  const owner = await findUserForLogin("owner1@example.test");
  if (!owner) throw new Error("Missing seeded owner");
  await expect(
    withPlatform((tx) =>
      tx.authSession.create({
        data: { userId: owner.id, platform: "web", refreshHash: randomUUID(), expiresAt: end },
      }),
    ),
  ).rejects.toThrow(/platform session requires an admin/i);
});

it("binds a device only to a session for the same school and user", async () => {
  const foreign = await withSchool(schoolB, (tx) => tx.authSession.findFirstOrThrow());
  const local = await withSchool(schoolA, (tx) => tx.authSession.findFirstOrThrow());
  const owner = await withSchool(schoolA, (tx) =>
    tx.user.findFirstOrThrow({ where: { role: "owner" } }),
  );
  const bind = (sessionId: string, userId: string) =>
    withSchool(schoolA, (tx) =>
      tx.deviceToken.create({
        data: {
          schoolId: schoolA,
          userId,
          sessionId,
          platform: "android",
          expoPushToken: randomUUID(),
          appVersion: "0.2.0",
        },
      }),
    );
  await expect(bind(foreign.id, local.userId)).rejects.toMatchObject({ code: "P2003" });
  await expect(bind(local.id, owner.id)).rejects.toMatchObject({ code: "P2003" });
  const device = await bind(local.id, local.userId);
  await withSchool(schoolA, async (tx) => {
    await tx.authSession.delete({ where: { id: local.id } });
    expect(await tx.deviceToken.findUnique({ where: { id: device.id } })).toBeNull();
    expect(await tx.deviceToken.count({ where: { userId: local.userId, sessionId: null } })).toBe(
      1,
    );
  });
});

it("restricts recorded TOTP time steps to admins", async () => {
  await expect(
    withSchool(schoolA, (tx) =>
      tx.user.updateMany({ where: { role: "owner" }, data: { totpLastStep: 1n } }),
    ),
  ).rejects.toThrow(/users_totp_last_step_check/);
  await expect(
    withPlatform((tx) => tx.user.update({ where: { id: adminId }, data: { totpLastStep: 1n } })),
  ).resolves.toMatchObject({ totpLastStep: 1n });
});

it("does not let two scheduled classes overlap or duplicate a generated date", async () => {
  const existing = await withSchool(schoolA, (tx) => tx.classSession.findFirstOrThrow());
  const { id: _id, createdAt: _createdAt, ...data } = existing;
  const create = (changes: Partial<Prisma.ClassSessionUncheckedCreateInput>) =>
    withSchool(schoolA, (tx) => tx.classSession.create({ data: { ...data, ...changes } }));
  await expect(
    create({ generatedFor: null }).catch((error) => {
      throw mapDatabaseError(error) ?? error;
    }),
  ).rejects.toMatchObject({ code: "SLOT_TAKEN" });
  await expect(create({ status: "needs_attention" })).rejects.toMatchObject({ code: "P2002" });
  await expect(create({ status: "needs_attention", generatedFor: null })).resolves.toMatchObject({
    status: "needs_attention",
  });
});

it("distinguishes a replayed client request ID from another unique constraint", async () => {
  const existing = await withSchool(schoolA, (tx) => tx.enrollment.findFirstOrThrow());
  const { id: _id, createdAt: _createdAt, ...data } = existing;
  const replay = await withSchool(schoolA, (tx) => tx.enrollment.create({ data })).catch(
    (error) => error,
  );
  expect(isClientRequestConflict(replay)).toBe(true);
  const student = await withSchool(schoolA, (tx) => tx.student.findFirstOrThrow());
  const duplicatePhone = await withSchool(schoolA, (tx) =>
    makeStudent(tx, schoolA, student.phoneE164),
  ).catch((error) => error);
  expect(mapDatabaseError(duplicatePhone)?.code).toBe("ALREADY_EXISTS");
  expect(isClientRequestConflict(duplicatePhone)).toBe(false);
});

it("allocates gap-free receipt numbers across concurrent transactions and a rollback", async () => {
  const school = await withPlatform((tx) => makeSchool(tx, "Receipt test school"));
  const year = "2026-27";
  const next = () => withSchool(school.id, (tx) => takeReceiptNumber(tx, school.id, year));
  await expect(
    withSchool(school.id, async (tx) => {
      expect(await takeReceiptNumber(tx, school.id, year)).toBe(1);
      throw new Error("roll back receipt");
    }),
  ).rejects.toThrow("roll back receipt");
  const numbers = await Promise.all(Array.from({ length: 12 }, next));
  expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

it("rejects a foreign audit actor on a local event", async () => {
  const actor = await withSchool(schoolB, (tx) => tx.user.findFirstOrThrow());
  await expect(
    withSchool(schoolA, (tx) =>
      tx.auditLog.create({
        data: {
          schoolId: schoolA,
          actorId: actor.id,
          action: "update",
          entity: "school",
          entityId: schoolA,
        },
      }),
    ),
  ).rejects.toThrow(/foreign key|audit actor/i);
});

it("preserves an issued receipt file after rendering completes", async () => {
  const issued = await withSchool(schoolA, async (tx) => {
    const original = await tx.receiptFile.findFirstOrThrow({ where: { kind: "original" } });
    return tx.receiptFile.update({
      where: { id: original.id },
      data: {
        renderStatus: "ready",
        pdfKey: `schools/${schoolA}/receipts/fixture.pdf`,
        sha256: "a".repeat(64),
      },
    });
  });
  await expect(
    withSchool(schoolA, (tx) =>
      tx.receiptFile.update({
        where: { id: issued.id },
        data: { sha256: "b".repeat(64) },
      }),
    ),
  ).rejects.toThrow(/issued receipt files are immutable/i);
  await expect(
    withSchool(schoolA, (tx) => tx.receiptFile.delete({ where: { id: issued.id } })),
  ).rejects.toThrow(/issued receipt files are immutable/i);
});

it("preserves seeded payments, void receipt files and fixture counts when seed is repeated", async () => {
  const counts = () =>
    withSchool(schoolA, async (tx) => ({
      students: await tx.student.count(),
      courses: await tx.course.count(),
      courseLessons: await tx.courseLesson.count(),
      enrolledLessons: await tx.enrollmentLesson.count(),
      payments: await tx.payment.count(),
      voids: await tx.payment.count({ where: { status: "void" } }),
      files: await tx.receiptFile.count(),
      lastNo: (await tx.receiptCounter.findFirstOrThrow({ where: { fy: "2026-27" } })).lastNo,
    }));
  const before = await counts();
  await seedDemo();
  expect(before).toEqual({
    students: 6,
    courses: 2,
    courseLessons: 50,
    enrolledLessons: 150,
    payments: 3,
    voids: 1,
    files: 4,
    lastNo: 2,
  });
  expect(await counts()).toEqual(before);
  const payment = await withSchool(schoolA, (tx) =>
    tx.payment.findFirstOrThrow({ where: { status: "valid" } }),
  );
  await expect(
    withSchool(schoolA, (tx) =>
      tx.payment.update({
        where: { id: payment.id },
        data: { amountPaise: 1 },
      }),
    ),
  ).rejects.toThrow(/payments can only be voided/i);
  await expect(
    withSchool(schoolA, (tx) => tx.payment.delete({ where: { id: payment.id } })),
  ).rejects.toThrow(/payments can only be voided/i);
  expect(await counts()).toEqual(before);
});

it("accepts every known alert and refuses an unknown kind", async () => {
  const add = (kind: string) =>
    withSchool(schoolA, async (tx) => {
      const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
      const source = await tx.auditLog.findFirstOrThrow();
      return tx.pushEvent.create({
        data: { schoolId: schoolA, recipientId: owner.id, sourceId: source.id, kind },
      });
    });
  for (const kind of [
    "new_student",
    "schedule_changed",
    "schedule_failed",
    "receipt_failed",
    "report_failed",
    "message_failed",
    "whatsapp_action_needed",
  ])
    await add(kind);
  await expect(add("unknown")).rejects.toThrow(/push_events_kind_check/);
});
it("protects receipt snapshots and paired claim tokens under RLS and rollback", async () => {
  const file = await withSchool(schoolA, (tx) =>
    tx.receiptFile.findFirstOrThrow({ where: { kind: "void" } }),
  );
  expect(file.renderInput).toMatchObject({ version: 1 });
  const id = file.id,
    claimId = randomUUID();
  for (const data of [
    { logoKey: "replacement" },
    { renderInput: { version: 2 } },
    { claimId },
    { claimedAt: instant },
    { claimId, claimedAt: instant, renderStatus: "failed" as const },
  ]) {
    await expect(
      withSchool(schoolA, (tx) => tx.receiptFile.update({ where: { id }, data })),
    ).rejects.toThrow(/immutable|receipt_files_claim_check/i);
  }
  expect(
    await withSchool(schoolB, (tx) =>
      tx.receiptFile.updateMany({ where: { id }, data: { claimId, claimedAt: instant } }),
    ),
  ).toEqual({ count: 0 });
  await expect(
    withSchool(schoolA, async (tx) => {
      await tx.receiptFile.update({ where: { id }, data: { claimId, claimedAt: instant } });
      await tx.receiptFile.updateMany({
        where: { id, claimedAt: { lt: end } },
        data: { claimId: randomUUID(), claimedAt: end },
      });
      expect(
        await tx.receiptFile.updateMany({
          where: { id, claimId },
          data: { claimedAt: null, claimId: null },
        }),
      ).toEqual({ count: 0 });
      throw Error("rollback claim");
    }),
  ).rejects.toThrow("rollback claim");
  expect(await withSchool(schoolA, (tx) => tx.receiptFile.findUnique({ where: { id } }))).toEqual(
    file,
  );
});
