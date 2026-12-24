import { randomUUID } from "node:crypto";
import { defaultLessons } from "@ds/shared";
import { now } from "@ds/shared/time";
import { hash } from "@node-rs/argon2";
import {
  disconnectDatabase,
  findUserForLogin,
  generateSessions,
  withSchool,
} from "../src/index.js";

const url = new URL(process.env.DATABASE_URL ?? "");
const mode = process.argv[2];
if (
  process.env.NODE_ENV !== "development" ||
  url.host !== "127.0.0.1:54339" ||
  url.pathname !== "/driving_school" ||
  !["25", "3", "inspect"].includes(mode ?? "")
)
  throw Error("Expected disposable database and 25, 3 or inspect");
const owner = await findUserForLogin("owner1@example.test");
const schoolId = owner?.schoolId;
if (!schoolId) throw Error("Seed demo first");
const password = randomUUID();
const passwordHash = await hash(password);
await withSchool(schoolId, async (tx) => {
  if (mode === "inspect") {
    console.log(
      await tx.enrollment
        .findMany({
          where: { student: { phoneE164: "+919999980003" } },
          select: {
            status: true,
            _count: { select: { lessons: { where: { completedAt: { not: null } } } } },
            sessions: {
              select: { startsAt: true, status: true, cancelCause: true },
              orderBy: { startsAt: "asc" },
            },
          },
        })
        .then((rows) => JSON.stringify(rows)),
      await tx.message.findMany({
        where: { relatedType: { in: ["m4_tick", "m7_tick"] } },
        select: { sendAfter: true, status: true, skipReason: true },
      }),
      await tx.pushEvent.groupBy({ by: ["kind", "status"], _count: true }),
    );
    return;
  }
  const at = now();
  const course = await tx.course.findFirstOrThrow();
  const audit = (entity: string, entityId: string) =>
    tx.auditLog.create({
      data: { schoolId, actorId: owner.id, entity, entityId, action: "create", at },
    });
  for (const [name, phoneE164, names] of [
    ["Suresh", "+919999980002", ["Ravi"]],
    ["Demo alternate", "+919999980006", ["Anil", "Ajay"]],
  ] as const) {
    const trainer = await tx.user.create({
      data: { schoolId, name, phoneE164, passwordHash, mustChangePassword: true, role: "trainer" },
    });
    await audit("user", trainer.id);
    for (const studentName of names) {
      const ravi = studentName === "Ravi";
      const student = await tx.student.create({
        data: {
          schoolId,
          name: studentName,
          phoneE164: `+91999998000${ravi ? 3 : studentName === "Anil" ? 4 : 5}`,
          dob: new Date("2000-01-01"),
          whatsappOptIn: true,
          optInAt: at,
        },
      });
      await audit("student", student.id);
      const lessonsTotal = ravi ? Number(mode) : 1;
      const e = await tx.enrollment.create({
        data: {
          schoolId,
          studentId: student.id,
          trainerId: trainer.id,
          courseId: course.id,
          feePaise: course.feePaise,
          lessonsTotal,
          slotMinutes: 30,
          slotStart: new Date(ravi ? "1970-01-01T07:00Z" : "1970-01-01T09:00Z"),
          startDate: new Date("2027-01-04"),
          clientRequestId: randomUUID(),
        },
      });
      await audit("enrollment", e.id);
      await tx.enrollmentLesson.createMany({
        data: defaultLessons
          .slice(0, lessonsTotal)
          .map((title, i) => ({ schoolId, enrollmentId: e.id, title, seq: i + 1 })),
      });
      await generateSessions(tx, e.id, "regenerate", owner.id, at);
    }
  }
}).finally(disconnectDatabase);
if (mode !== "inspect") console.log("Temporary trainer password", password);
