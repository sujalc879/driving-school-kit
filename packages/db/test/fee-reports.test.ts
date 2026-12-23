import { randomUUID } from "node:crypto";
import { receiptNumber } from "@ds/shared";
import { feeReportQuerySchema } from "@ds/shared/contract";
import { afterAll, beforeAll, expect, it } from "vitest";
import { disconnectDatabase, feeReport, reportDocument, withSchool } from "../src/index.js";
import { makeEnrollment, makeStudent, resetTestDb } from "./helpers.js";

const period = { view: "monthly", period: "2026-04" } as const;
const at = new Date("2027-05-05T06:10:00+05:30");
const snapshot = {
  isolationLevel: "RepeatableRead",
  operation: "fees.export",
  timeoutMs: 30000,
} as const;
beforeAll(resetTestDb);
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});
let phoneSequence = 80200;

async function setup() {
  const schoolId = randomUUID();
  return withSchool(schoolId, async (tx) => {
    await tx.school.create({ data: { id: schoolId, name: "Report school", receiptPrefix: "M6" } });
    const owner = await tx.user.create({
      data: {
        schoolId,
        name: "Owner",
        email: `${randomUUID()}@example.test`,
        role: "owner",
        passwordHash: randomUUID(),
      },
    });
    const trainer = await tx.user.create({
      data: {
        schoolId,
        name: "Trainer",
        phoneE164: `+9199999${phoneSequence++}`,
        role: "trainer",
        passwordHash: randomUUID(),
      },
    });
    const student = await makeStudent(tx, schoolId, "+919999982001");
    async function enroll(name: string) {
      const course = await tx.course.create({ data: { schoolId, name, feePaise: 2_000_000_000 } });
      const e = await makeEnrollment(tx, {
        schoolId,
        trainerId: trainer.id,
        studentId: student.id,
        courseId: course.id,
      });
      return tx.enrollment.update({ where: { id: e.id }, data: { feePaise: course.feePaise } });
    }
    const first = await enroll("Old name"),
      second = await enroll("Car");
    const payment = (sequence: number, amountPaise: number, mode: "cash" | "upi" = "cash") => ({
      id: randomUUID(),
      schoolId,
      enrollmentId: first.id,
      recordedBy: owner.id,
      amountPaise,
      mode,
      paidOn: new Date("2026-04-30"),
      createdAt: at,
      clientRequestId: randomUUID(),
      receiptNo: receiptNumber("M6", "2026-27", sequence),
    });
    return { schoolId, first, second, payment };
  });
}

it("reconciles all valid receipts once", async () => {
  const { schoolId, first, second, payment } = await setup();
  await withSchool(schoolId, async (tx) => {
    const pending = payment(1, 1),
      failed = payment(2, 1_750_000_000, "upi");
    await tx.payment.createMany({
      data: [pending, failed, { ...payment(3, 1_000_000_000), enrollmentId: second.id }],
    });
    await tx.receiptFile.createMany({
      data: [
        { schoolId, paymentId: pending.id, kind: "original" },
        { schoolId, paymentId: failed.id, kind: "original", renderStatus: "failed" },
      ],
    });
    await tx.student.update({
      where: { id: first.studentId },
      data: { archivedAt: at, name: "Current student" },
    });
    await tx.course.update({
      where: { id: first.courseId },
      data: { isActive: false, name: "Car" },
    });
    await tx.enrollment.update({ where: { id: first.id }, data: { status: "cancelled" } });
    await tx.enrollment.update({ where: { id: second.id }, data: { status: "completed" } });
  });
  const doc = await withSchool(schoolId, (tx) => reportDocument(tx, period, at), snapshot);
  expect(doc).toMatchObject({
    schoolName: "Report school",
    asOf: at.toISOString(),
    collectedPaise: 2_750_000_001,
    cashPaise: 1_000_000_001,
    upiPaise: 1_750_000_000,
    receiptCount: 3,
    voidCount: 0,
  });
  expect(doc.courses).toHaveLength(2);
  expect(doc.courses).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        courseId: first.courseId,
        courseName: "Car",
        receiptCount: 2,
        collectedPaise: 1_750_000_001,
      }),
      expect.objectContaining({
        courseId: second.courseId,
        courseName: "Car",
        receiptCount: 1,
        collectedPaise: 1_000_000_000,
      }),
    ]),
  );
  expect(doc.breakdown[29]).toMatchObject({
    bucket: "2026-04-30",
    receiptCount: 3,
    collectedPaise: doc.collectedPaise,
  });
  expect(
    doc.valid.every((r) => r.studentName === "Current student" && r.courseName === "Car"),
  ).toBe(true);
});

it("keeps report pages and exports consistent", async () => {
  const { schoolId, payment } = await setup();
  const voidDetails = { status: "void" as const, voidedAt: at, voidReason: "Reversed next FY" };
  const data = Array.from({ length: 1102 }, (_, i) => ({
    ...payment(i + 1, 1),
    ...(i >= 1001 ? voidDetails : {}),
  }));
  await withSchool(schoolId, (tx) => tx.payment.createMany({ data }));
  await withSchool(
    schoolId,
    async (tx) => {
      const doc = await reportDocument(tx, period, at);
      expect(doc.valid).toHaveLength(1001);
      expect(doc.voided).toHaveLength(101);
      for (const status of ["valid", "void"] as const) {
        const expected = data
          .filter((r) => (r.status ?? "valid") === status)
          .map((r) => r.id)
          .sort()
          .reverse();
        expect((status === "valid" ? doc.valid : doc.voided).map((r) => r.id)).toEqual(expected);
        let cursor: string | null = null;
        const ids: string[] = [];
        do {
          const result = await feeReport(
            tx,
            feeReportQuerySchema.parse({
              ...period,
              status,
              ...(cursor ? { cursor, limit: 100 } : {}),
            }),
          );
          expect(result).toMatchObject({
            receiptCount: 1001,
            collectedPaise: 1001,
            voidCount: 101,
          });
          if (!cursor) expect(result.items).toHaveLength(25);
          ids.push(...result.items.map((r) => r.id));
          cursor = result.nextCursor;
        } while (cursor);
        expect(ids).toEqual(expected);
      }
    },
    snapshot,
  );
});

it("keeps paged reports available when an export exceeds 25,000 receipts", async () => {
  const { schoolId, payment } = await setup();
  const sample = payment(1, 1);
  await withSchool(
    schoolId,
    async (tx) => {
      await tx.$executeRaw`
      INSERT INTO payments (id,school_id,enrollment_id,amount_paise,mode,paid_on,recorded_by,receipt_no,client_request_id)
      SELECT gen_random_uuid(),${schoolId}::uuid,${sample.enrollmentId}::uuid,1,'cash','2026-04-30'::date,
             ${sample.recordedBy}::uuid,'M6/2026-27/'||(10000+n)::text,gen_random_uuid()
      FROM generate_series(1,25001) n`;
      const result = await feeReport(tx, feeReportQuerySchema.parse(period));
      expect(result.receiptCount).toBe(25001);
      expect(result.items).toHaveLength(25);
      await expect(reportDocument(tx, period, at)).rejects.toThrow("shorter period");
    },
    snapshot,
  );
}, 30000);

it("retains the original snapshot across a concurrent void and refreshes the paid period", async () => {
  const { schoolId, payment } = await setup();
  const p = payment(1, 20);
  await withSchool(schoolId, (tx) => tx.payment.create({ data: p }));
  await withSchool(
    schoolId,
    async (tx) => {
      const count = await tx.payment.count({ where: { status: "valid" } });
      expect(count).toBe(1);
      await withSchool(schoolId, (other) =>
        other.payment.update({
          where: { id: p.id },
          data: {
            status: "void",
            voidReason: "Next FY",
            voidedAt: at,
          },
        }),
      );
      expect((await feeReport(tx, feeReportQuerySchema.parse(period))).items).toMatchObject([
        { id: p.id, status: "valid" },
      ]);
      expect((await reportDocument(tx, period, at)).valid).toHaveLength(count);
    },
    snapshot,
  );
  const updated = await withSchool(schoolId, (tx) => reportDocument(tx, period, at), snapshot);
  expect(updated).toMatchObject({
    collectedPaise: 0,
    receiptCount: 0,
    voidCount: 1,
    courses: [],
    valid: [],
    voided: [{ id: p.id, voidedAt: at.toISOString() }],
  });
});
