import { defaultLessons, receiptNumber } from "@ds/shared";
import { receiptInputSchema } from "@ds/shared/contract";
import { hash } from "@node-rs/argon2";
import { type Tx, takeReceiptNumber, withPlatform, withSchool } from "../src/index.js";

export const demoPassword = "DrivingSchoolDemo!26";

const demoSchools = [
  { number: 1, name: "Deccan Demo Driving School", receiptPrefix: "DECCAN" },
  { number: 2, name: "Konkan Demo Driving School", receiptPrefix: "KONKAN" },
] as const;

type DemoSchool = (typeof demoSchools)[number];

function demoId(school: number, sequence: number): string {
  return `dc500000-0000-4000-800${school}-${String(sequence).padStart(12, "0")}`;
}

function demoPhone(school: number, sequence: number): string {
  return `+9199999${school}${String(sequence).padStart(4, "0")}`;
}

function date(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

async function seedPayments(tx: Tx, school: DemoSchool, schoolId: string, ownerId: string) {
  const entries = [
    { sequence: 1, day: "2026-03-31", year: "2025-26", amountPaise: 100_000, voided: false },
    { sequence: 2, day: "2026-04-01", year: "2026-27", amountPaise: 175_000, voided: false },
    { sequence: 3, day: "2026-04-02", year: "2026-27", amountPaise: 50_000, voided: true },
  ] as const;
  for (const entry of entries) {
    const paymentId = demoId(school.number, 400 + entry.sequence);
    const n = school.number,
      i = entry.sequence;
    const renderInput = receiptInputSchema.parse({
      version: 1,
      origin: "payment",
      schoolName: school.name,
      address: null,
      studentName: ["Aarav Demo", "Diya Demo", "Kabir Demo"][i - 1],
      courseName: i === 2 ? "Automatic car" : "Manual car",
      feePaise: 650000,
      discountPaise: 0,
      paidPaise: entry.amountPaise,
      balancePaise: 650000 - entry.amountPaise,
    });
    const existing = await tx.payment.findUnique({ where: { id: paymentId } });
    if (existing) {
      // The historical fixtures had exactly one payment per enrollment and no logo.
      const url = new URL(process.env.DATABASE_URL || "file:///");
      if (
        process.env.NODE_ENV === "development" &&
        url.host === "127.0.0.1:54339" &&
        url.pathname === "/driving_school" &&
        existing.enrollmentId === demoId(n, 200 + i) &&
        existing.clientRequestId === demoId(n, 500 + i) &&
        existing.recordedBy === ownerId &&
        existing.amountPaise === entry.amountPaise &&
        existing.paidOn.getTime() === date(entry.day).getTime() &&
        existing.mode === (i === 1 ? "cash" : "upi") &&
        !existing.note &&
        !existing.upiRef &&
        existing.receiptNo === receiptNumber(school.receiptPrefix, entry.year, i === 3 ? 2 : 1) &&
        (entry.voided
          ? existing.status === "void" &&
            existing.voidReason === "Demo correction" &&
            existing.voidedAt?.getTime() === date("2026-04-03").getTime()
          : existing.status === "valid")
      ) {
        await tx.$executeRaw`UPDATE receipt_files SET render_input=${JSON.stringify(renderInput)}::jsonb
          WHERE payment_id=${paymentId}::uuid AND render_status='pending' AND render_input IS NULL
          AND logo_key IS NULL AND (kind='original' OR ${entry.voided})`;
      }
      continue;
    }

    const number = await takeReceiptNumber(tx, schoolId, entry.year);
    const receiptNo = receiptNumber(school.receiptPrefix, entry.year, number);
    await tx.payment.create({
      data: {
        id: paymentId,
        schoolId,
        enrollmentId: demoId(school.number, 200 + entry.sequence),
        amountPaise: entry.amountPaise,
        mode: entry.sequence === 1 ? "cash" : "upi",
        paidOn: date(entry.day),
        recordedBy: ownerId,
        receiptNo,
        clientRequestId: demoId(school.number, 500 + entry.sequence),
      },
    });
    await tx.receiptFile.create({ data: { schoolId, paymentId, renderInput, kind: "original" } });
    await tx.auditLog.create({
      data: {
        schoolId,
        actorId: ownerId,
        action: "create",
        entity: "payment",
        entityId: paymentId,
      },
    });

    if (entry.voided) {
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: "void", voidReason: "Demo correction", voidedAt: date("2026-04-03") },
      });
      await tx.receiptFile.create({ data: { schoolId, paymentId, renderInput, kind: "void" } });
      await tx.auditLog.create({
        data: {
          schoolId,
          actorId: ownerId,
          action: "void",
          entity: "payment",
          entityId: paymentId,
        },
      });
    }
  }
}

async function seedSchool(school: DemoSchool, passwordHash: string) {
  const n = school.number;
  const schoolId = demoId(n, 1);
  const ownerId = demoId(n, 2);
  const trainerIds = [demoId(n, 3), demoId(n, 4)] as const;
  const courseIds = [demoId(n, 5), demoId(n, 6)] as const;
  const holidayId = demoId(n, 7);
  const names = ["Aarav", "Diya", "Kabir", "Meera", "Neel", "Tara"];

  await withSchool(schoolId, async (tx) => {
    // Serializes two seed runs for this school, including receipt number allocation.
    await tx.$queryRaw`SELECT id FROM schools WHERE id = ${schoolId}::uuid FOR UPDATE`;
    await tx.user.createMany({
      skipDuplicates: true,
      data: [
        {
          id: ownerId,
          schoolId,
          role: "owner",
          name: "Demo owner",
          email: `owner${n}@example.test`,
          passwordHash,
        },
        ...trainerIds.map((id, index) => ({
          id,
          schoolId,
          role: "trainer" as const,
          name: `Demo trainer ${index + 1}`,
          phoneE164: demoPhone(n, 10 + index),
          passwordHash,
          mustChangePassword: true,
        })),
      ],
    });
    await tx.course.createMany({
      skipDuplicates: true,
      data: courseIds.map((id, index) => ({
        id,
        schoolId,
        name: index === 0 ? "Manual car" : "Automatic car",
        feePaise: 650_000,
      })),
    });
    await tx.courseLesson.createMany({
      skipDuplicates: true,
      data: courseIds.flatMap((courseId) =>
        defaultLessons.map((title, index) => ({ schoolId, courseId, seq: index + 1, title })),
      ),
    });

    for (const [index, name] of names.entries()) {
      const sequence = index + 1;
      const courseIndex = index % 2 === 0 ? 0 : 1;
      const studentId = demoId(n, 100 + sequence);
      const enrollmentId = demoId(n, 200 + sequence);
      const minor = index >= 4;
      const hasGuardianConsent = index === 4;
      const student = await tx.student.createMany({
        skipDuplicates: true,
        data: {
          id: studentId,
          schoolId,
          name: `${name} Demo`,
          phoneE164: demoPhone(n, 100 + index),
          dob: date(minor ? "2010-06-15" : "2002-06-15"),
          whatsappOptIn: true,
          optInAt: date("2026-03-30"),
          guardianName: minor ? "Demo guardian" : null,
          guardianPhoneE164: minor ? demoPhone(n, 120 + index) : null,
          guardianConsentAt: hasGuardianConsent ? date("2026-03-30") : null,
        },
      });
      const enrollment = await tx.enrollment.createMany({
        skipDuplicates: true,
        data: {
          id: enrollmentId,
          schoolId,
          studentId,
          courseId: courseIds[courseIndex],
          trainerId: trainerIds[courseIndex],
          feePaise: 650_000,
          lessonsTotal: defaultLessons.length,
          slotStart: new Date(`1970-01-01T0${7 + Math.floor(index / 2)}:00:00Z`),
          slotMinutes: 30,
          startDate: date("2026-03-30"),
          clientRequestId: demoId(n, 300 + sequence),
        },
      });
      await tx.enrollmentLesson.createMany({
        skipDuplicates: true,
        data: defaultLessons.map((title, lesson) => ({
          schoolId,
          enrollmentId,
          seq: lesson + 1,
          title,
        })),
      });
      if (student.count > 0) {
        await tx.auditLog.create({
          data: {
            schoolId,
            actorId: ownerId,
            action: "create",
            entity: "student",
            entityId: studentId,
          },
        });
      }
      if (enrollment.count > 0) {
        await tx.auditLog.create({
          data: {
            schoolId,
            actorId: ownerId,
            action: "create",
            entity: "enrollment",
            entityId: enrollmentId,
          },
        });
      }
    }

    const holiday = await tx.schoolHoliday.createMany({
      skipDuplicates: true,
      data: { id: holidayId, schoolId, date: date("2026-12-25"), reason: "Demo holiday" },
    });
    if (holiday.count > 0) {
      await tx.auditLog.create({
        data: {
          schoolId,
          actorId: ownerId,
          action: "create",
          entity: "school_holiday",
          entityId: holidayId,
        },
      });
    }
    await seedPayments(tx, school, schoolId, ownerId);
  });
}

export async function seedDemo() {
  const passwordHash = await hash(demoPassword);
  await withPlatform(async (tx) => {
    await tx.school.createMany({
      skipDuplicates: true,
      data: demoSchools.map(({ number, name, receiptPrefix }) => ({
        id: demoId(number, 1),
        name,
        receiptPrefix,
        phoneE164: demoPhone(number, 1),
      })),
    });
    await tx.user.createMany({
      skipDuplicates: true,
      data: {
        id: demoId(0, 1),
        role: "admin",
        name: "Demo admin",
        email: "admin@example.test",
        passwordHash,
      },
    });
  });
  for (const school of demoSchools) await seedSchool(school, passwordHash);
}
