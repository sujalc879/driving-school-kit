import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { makeEnrollment, makeStudent } from "@ds/db/test";
import {
  admittedSchema,
  collectionsSchema,
  courseSchema,
  feeReportSchema,
  recordedSchema,
  trainerSchema,
} from "@ds/shared/contract";
import { beforeAll, expect, it } from "vitest";
import { fixture, trainerPhone } from "../fixtures.js";

const a = fixture(),
  b = fixture();
const april = "fee-reports?view=monthly&period=2026-04";
let valid: string, voided: string, march: string, foreign: string;

async function enrollment({ schoolId }: ReturnType<typeof fixture>, name: string) {
  const phoneE164 = await trainerPhone();
  return withSchool(schoolId, async (tx) => {
    const student = await makeStudent(tx, schoolId, "+919999981101", name);
    const trainer = await tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        phoneE164,
        name: "Trainer",
        passwordHash: randomUUID(),
      },
    });
    const course = await tx.course.create({ data: { schoolId, name: "Car", feePaise: 650000 } });
    const e = await makeEnrollment(tx, {
      schoolId,
      studentId: student.id,
      trainerId: trainer.id,
      courseId: course.id,
    });
    await tx.enrollment.update({ where: { id: e.id }, data: { feePaise: 650000 } });
    return e.id;
  });
}

beforeAll(async () => {
  const enrollmentId = await enrollment(a, "First school");
  const pay = async (paidOn: string, amountPaise: number, mode: string) =>
    recordedSchema.parse(
      (
        await a.call("POST", "payments", {
          enrollmentId,
          clientRequestId: randomUUID(),
          amountPaise,
          mode,
          paidOn,
          note: "Private note",
          ...(mode === "upi" ? { upiRef: "Private reference" } : {}),
        })
      ).json(),
    ).paymentId;
  march = await pay("2026-03-31", 100000, "cash");
  valid = await pay("2026-04-01", 175000, "upi");
  voided = await pay("2026-04-02", 50000, "upi");
  expect(
    (await a.call("POST", `payments/${voided}/void`, { reason: "Private correction" })).statusCode,
  ).toBe(200);
  foreign = recordedSchema.parse(
    (
      await b.call("POST", "payments", {
        enrollmentId: await enrollment(b, "Second school"),
        clientRequestId: randomUUID(),
        amountPaise: 1,
        paidOn: "2026-04-01",
        mode: "cash",
      })
    ).json(),
  ).paymentId;
});

it("returns April collections without the void", async () => {
  const response = await a.call("GET", april);
  expect(response.statusCode).toBe(200);
  expect(response.headers["cache-control"]).toBe("private, no-store");
  const report = feeReportSchema.parse(response.json());
  expect(report).toMatchObject({
    collectedPaise: 175000,
    cashPaise: 0,
    upiPaise: 175000,
    receiptCount: 1,
    voidCount: 1,
    items: [
      {
        id: valid,
        paidOn: "2026-04-01",
        studentName: "First school",
        amountPaise: 175000,
        status: "valid",
      },
    ],
    courses: [{ courseName: "Car", collectedPaise: 175000, receiptCount: 1 }],
    nextCursor: null,
  });
  expect(report.breakdown).toHaveLength(30);
  expect(report.breakdown[0]).toMatchObject({ bucket: "2026-04-01", collectedPaise: 175000 });
  expect(report.breakdown.slice(1).every((row) => row.collectedPaise === 0)).toBe(true);
  const reversal = await a.call("GET", `${april}&status=void`);
  expect(feeReportSchema.parse(reversal.json())).toMatchObject({
    collectedPaise: 175000,
    receiptCount: 1,
    voidCount: 1,
    courses: report.courses,
    breakdown: report.breakdown,
    items: [
      {
        id: voided,
        paidOn: "2026-04-02",
        status: "void",
        amountPaise: 50000,
        voidedAt: expect.any(String),
      },
    ],
  });
  expect(response.body + reversal.body).not.toMatch(
    /Second school|Private|phone|guardian|dob|upiRef|note|voidReason/i,
  );
});

it("uses paid dates at FY boundaries and includes zero buckets", async () => {
  const get = async (query: string) =>
    feeReportSchema.parse((await a.call("GET", `fee-reports?${query}`)).json());
  expect(await get("view=quarterly&period=2025-26-Q4")).toMatchObject({
    cashPaise: 100000,
    voidCount: 0,
    items: [{ id: march }],
    breakdown: [
      { bucket: "2026-01-01", collectedPaise: 0 },
      { bucket: "2026-02-01", collectedPaise: 0 },
      { bucket: "2026-03-01", collectedPaise: 100000 },
    ],
  });
  const year = await get("view=yearly&period=2026-27");
  expect(year).toMatchObject({
    receiptCount: 1,
    voidCount: 1,
    collectedPaise: 175000,
    items: [{ id: valid }],
  });
  expect(year.breakdown).toHaveLength(12);
  expect(await get("view=monthly&period=2026-02")).toMatchObject({
    items: [],
    courses: [],
    receiptCount: 0,
    voidCount: 0,
    collectedPaise: 0,
    nextCursor: null,
  });
});

it("isolates school totals and rejects foreign, missing, out-of-period and wrong-status cursors", async () => {
  expect(feeReportSchema.parse((await b.call("GET", april)).json())).toMatchObject({
    cashPaise: 1,
    receiptCount: 1,
    voidCount: 0,
    items: [{ id: foreign, studentName: "Second school" }],
  });
  for (const id of [foreign, randomUUID(), march, voided]) {
    expect((await a.call("GET", `${april}&cursor=${id}`)).statusCode).toBe(404);
  }
  for (const param of [
    "limit=0",
    "limit=101",
    "cursor=no",
    "status=all",
    "schoolId=x",
    "view=yearly",
  ]) {
    expect((await a.call("GET", `${april}&${param}`)).statusCode).toBe(400);
  }
});

const current = fixture();
it("agrees with Home for an admission and a later payment this month", async () => {
  const { call } = current;
  const course = courseSchema.parse(
    (await call("POST", "courses", { name: "Manual", feePaise: 500000 })).json(),
  );
  const trainer = trainerSchema.parse(
    (
      await call("POST", "trainers", {
        name: "Trainer",
        phone: await trainerPhone(),
        temporaryPassword: randomUUID(),
      })
    ).json(),
  );
  const { enrollmentId } = admittedSchema.parse(
    (
      await call("POST", "admissions", {
        clientRequestId: randomUUID(),
        courseId: course.id,
        trainerId: trainer.id,
        student: { name: "Student", phone: "9999980003", dob: "2000-05-01", whatsappOptIn: false },
        startDate: "2027-01-04",
        slotStart: "07:00",
        firstPayment: { mode: "upi", amountPaise: 150000, paidOn: "2027-01-02" },
      })
    ).json(),
  );
  expect(
    (
      await call("POST", "payments", {
        enrollmentId,
        clientRequestId: randomUUID(),
        mode: "cash",
        amountPaise: 12550,
        paidOn: "2027-01-04",
      })
    ).statusCode,
  ).toBe(201);
  const home = collectionsSchema.parse((await call("GET", "collections")).json());
  expect(home.monthPaise).toBe(162550);
  const report = feeReportSchema.parse(
    (await call("GET", "fee-reports?view=monthly&period=2027-01")).json(),
  );
  expect(report).toMatchObject({
    receiptCount: 2,
    cashPaise: 12550,
    upiPaise: 150000,
    collectedPaise: home.monthPaise,
    items: [{ paidOn: "2027-01-04" }, { paidOn: "2027-01-02" }],
  });
});
