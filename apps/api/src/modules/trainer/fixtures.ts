import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { admittedSchema, courseSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { expect } from "vitest";
import { startSession } from "../auth/session.js";
import { fixture, trainerPhone } from "../owner/fixtures.js";

export function classroom(options?: Parameters<typeof fixture>[0]) {
  const { app, call, schoolId } = fixture(options);
  let number = 0;
  async function enroll(total = 3, name = "Ravi") {
    const phoneE164 = await trainerPhone();
    const { token, trainerId } = await withSchool(schoolId, async (tx) => {
      const trainer = await tx.user.create({
        data: { name: "Suresh", schoolId, role: "trainer", phoneE164, passwordHash: randomUUID() },
      });
      return {
        trainerId: trainer.id,
        token: (await startSession(tx, app.authCrypto, trainer, "android")).accessToken,
      };
    });
    const course = courseSchema.parse(
      (
        await call("POST", "courses", {
          name: randomUUID(),
          feePaise: 50000,
          lessons: Array.from({ length: total }, (_, i) => `Lesson ${i + 1}`),
        })
      ).json(),
    );
    const admission = {
      clientRequestId: randomUUID(),
      courseId: course.id,
      trainerId,
      startDate: "2027-01-04",
      slotStart: "07:00",
      student: {
        name,
        dob: "2000-01-01",
        phone: `999998${String(++number).padStart(4, "0")}`,
        whatsappOptIn: true,
      },
    };
    const { enrollmentId, studentId } = admittedSchema.parse(
      (await call("POST", "admissions", admission)).json(),
    );
    const data = await withSchool(schoolId, async (tx) => ({
      lessons: await tx.enrollmentLesson.findMany({
        where: { enrollmentId },
        orderBy: { seq: "asc" },
      }),
      sessions: await tx.classSession.findMany({
        where: { enrollmentId },
        orderBy: { startsAt: "asc" },
        select: { id: true, startsAt: true, endsAt: true },
      }),
    }));
    const path = `enrollments/${enrollmentId}/checklist`;
    async function request(
      method: "GET" | "POST" | "DELETE",
      url: string,
      payload?: object,
      bearer = token,
      version = "0.2.0",
    ) {
      const res = await app.inject({
        method,
        url: `/v1/trainer/${url}`,
        headers: { authorization: `Bearer ${bearer}`, "x-app-version": version },
        payload,
      });
      expect(res.body).not.toMatch(/"[^"]*(fee|paise|balance|payment|discount)[^"]*"\s*:/i);
      return res;
    }
    function tick(i: number, confirmSecond = false) {
      return {
        clientRequestId: randomUUID(),
        enrollmentId,
        lessonId: data.lessons[i]?.id,
        confirmSecond,
      };
    }
    return {
      ...data,
      path,
      request,
      tick,
      token,
      studentId,
      enrollmentId,
      trainerId,
      admission,
      at: now(),
    };
  }
  return { app, schoolId, call, enroll };
}
