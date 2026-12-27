import { createHash, randomInt, randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { makePhone, makeWhatsapp, schoolRowIds } from "@ds/db/test";
import { exportKey, exportStore, receiptKey, receiptStore } from "@ds/integrations/storage";
import type { SessionIdentity } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import { startSession } from "../modules/auth/session.js";
import { trainerPhone } from "../modules/owner/fixtures.js";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const letters = "bcdfghjklmnpqrstvwxz";
const word = () => Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join("");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export type Role = "owner" | "trainer";
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * One school with one of everything: two students, classes, ticks, money, files, messages
 * and a WhatsApp connection. All its texts contain one random word, so that a single search
 * shows whether an answer holds anything of this school.
 */
export async function createWorld(app: FastifyInstance) {
  const schoolId = randomUUID();
  const mark = word();
  const phones = [await trainerPhone(), await trainerPhone()] as const;
  const studentPhones = [0, 1, 2].map((n) => `99999${randomInt(3000, 8999)}${n}`);
  const at = now();
  const identities: Record<string, SessionIdentity> = {};

  const people = await withSchool(schoolId, async (tx) => {
    await tx.school.create({
      data: { id: schoolId, name: `${mark} School`, receiptPrefix: "XS", address: `${mark} Road` },
    });
    const person = (role: Role, name: string, login: { email: string } | { phoneE164: string }) =>
      tx.user.create({
        data: { schoolId, role, name: `${mark} ${name}`, passwordHash: randomUUID(), ...login },
      });
    const owner = await person("owner", "Owner", { email: `${mark}@example.test` });
    const trainer = await person("trainer", "Trainer", { phoneE164: phones[0] });
    const spare = await person("trainer", "Spare", { phoneE164: phones[1] });
    for (const [name, user, platform] of [
      ["owner", owner, "android"],
      ["browser", owner, "web"],
      ["trainer", trainer, "android"],
    ] as const) {
      const { accessToken } = await startSession(tx, app.authCrypto, user, platform);
      const identity = await app.authCrypto.readAccess(accessToken);
      if (identity) identities[name] = identity;
    }
    await makeWhatsapp(tx, schoolId, at, { displayName: `${mark} WhatsApp` });
    await makePhone(tx, { schoolId, userId: trainer.id }, at, `ExponentPushToken[${mark}]`);
    return { ownerId: owner.id, trainerId: trainer.id, spareTrainerId: spare.id };
  });

  async function headers(role: Role, web = false) {
    const identity = identities[web ? "browser" : role];
    if (!identity) throw Error("Missing session");
    return {
      "x-app-version": "0.2.0",
      authorization: `Bearer ${await app.authCrypto.access(identity)}`,
      ...(web ? { origin: "http://localhost:8081" } : {}),
    };
  }
  async function make(role: Role, method: Method, path: string, payload: object, web = false) {
    const response = await app.inject({
      method,
      url: `/v1/${role}/${path}`,
      headers: await headers(role, web),
      payload,
    });
    if (response.statusCode >= 300) throw Error(`${method} ${path}: ${response.body}`);
    return response.body ? response.json() : {};
  }

  const course = await make("owner", "POST", "courses", {
    name: `${mark} Course`,
    feePaise: 500_000,
    lessons: ["one", "two", "three", "four"].map((n) => `${mark} lesson ${n}`),
  });
  const admit = (index: number, slotStart: string, firstPayment?: object) =>
    make("owner", "POST", "admissions", {
      clientRequestId: randomUUID(),
      courseId: course.id,
      trainerId: people.trainerId,
      startDate: "2027-01-04",
      slotStart,
      student: {
        name: `${mark} Student`,
        dob: "2000-01-01",
        phone: studentPhones[index],
        whatsappOptIn: true,
        address: `${mark} Street`,
      },
      ...(firstPayment ? { firstPayment } : {}),
    });
  const paid = await admit(0, "07:00", {
    amountPaise: 123_456,
    mode: "upi",
    upiRef: mark,
    paidOn: "2027-01-04",
    note: `${mark} note`,
  });
  const plain = await admit(1, "08:00");
  const holiday = await make("owner", "POST", "holidays", {
    date: "2027-01-26",
    reason: `${mark} holiday`,
  });
  await make("owner", "PUT", "settings/logo", { mimeType: "image/png", base64: png });

  const rows = await withSchool(schoolId, async (tx) => {
    const lessons = (enrollmentId: string) =>
      tx.enrollmentLesson.findMany({ where: { enrollmentId }, orderBy: { seq: "asc" } });
    const classes = (enrollmentId: string) =>
      tx.classSession.findMany({ where: { enrollmentId }, orderBy: { startsAt: "asc" } });
    return {
      paidLessons: await lessons(paid.enrollmentId),
      lessons: await lessons(plain.enrollmentId),
      classes: await classes(plain.enrollmentId),
      payment: await tx.payment.findFirstOrThrow({ include: { receiptFiles: true } }),
    };
  });
  const [today, tomorrow] = rows.classes;
  const [receipt] = rows.payment.receiptFiles;
  const [first, second] = rows.paidLessons;
  const [lesson] = rows.lessons;
  if (!today || !tomorrow || !receipt || !first || !second || !lesson) throw Error("No records");

  const tick = (role: Role, lessonId: string) =>
    make(role, "POST", "ticks", {
      clientRequestId: randomUUID(),
      enrollmentId: paid.enrollmentId,
      lessonId,
      confirmSecond: true,
    });
  const trainerTick = await tick("trainer", first.id);
  const ownerTick = await tick("owner", second.id);
  const signup = await make(
    "owner",
    "POST",
    "whatsapp/signup",
    { clientRequestId: randomUUID() },
    true,
  );
  const report = { view: "monthly", period: "2027-01", format: "pdf" } as const;
  const exported = await make("owner", "POST", "fee-reports/exports", {
    ...report,
    clientRequestId: randomUUID(),
  });

  // The worker's part: finished files, a refused message and a class with a clash.
  const bytes = Buffer.from(`%PDF-${mark}`);
  const sha256 = sha(bytes);
  const pdfKey = receiptKey(schoolId, rows.payment.receiptNo, "original");
  await receiptStore(schoolId).putIfAbsent(pdfKey, bytes, {
    receiptFileId: receipt.id,
    inputSha256: sha256,
    sha256,
  });
  const fileKey = exportKey(schoolId, exported.id, "pdf");
  const stamp = at.toISOString();
  await exportStore(schoolId).putIfAbsent(fileKey, bytes, {
    ...report,
    exportId: exported.id,
    sha256,
    asOf: stamp,
    publishedAt: stamp,
  });
  const extra = await withSchool(schoolId, async (tx) => {
    await tx.receiptFile.update({
      where: { id: receipt.id },
      data: { pdfKey, sha256, renderStatus: "ready" },
    });
    await tx.reportExport.update({
      where: { id: exported.id },
      data: {
        status: "ready",
        fileKey,
        sha256,
        asOf: at,
        publishedAt: at,
        expiresAt: new Date(+at + 86_400_000),
      },
    });
    const message = await tx.message.findFirstOrThrow({
      where: { relatedId: trainerTick.tickId, templateName: "lesson_completed" },
    });
    await tx.message.update({
      where: { id: message.id },
      data: { status: "failed", errorCode: "meta_131026", dispatchStartedAt: at },
    });
    const clash = await tx.classSession.create({
      data: {
        schoolId,
        enrollmentId: plain.enrollmentId,
        trainerId: people.trainerId,
        startsAt: new Date("2027-01-20T01:30:00Z"),
        endsAt: new Date("2027-01-20T02:00:00Z"),
        status: "needs_attention",
        reason: `${mark} clash`,
      },
    });
    return { messageId: message.id, clashId: clash.id };
  });

  return {
    ...people,
    ...extra,
    schoolId,
    mark,
    headers,
    courseId: course.id as string,
    holidayId: holiday.id as string,
    /** Paid once and ticked twice. */
    paid: { studentId: paid.studentId as string, enrollmentId: paid.enrollmentId as string },
    /** Nothing has happened yet. */
    plain: {
      studentId: plain.studentId as string,
      enrollmentId: plain.enrollmentId as string,
      lessonId: lesson.id,
    },
    newPhone: studentPhones[2] ?? "",
    today: { id: today.id, startsAt: today.startsAt.toISOString() },
    tomorrow: { id: tomorrow.id, startsAt: tomorrow.startsAt.toISOString() },
    paymentId: rows.payment.id,
    receiptFileId: receipt.id,
    exportId: exported.id as string,
    trainerTickId: trainerTick.tickId as string,
    ownerTickId: ownerTick.tickId as string,
    signup: { attemptId: signup.attemptId as string, state: signup.state as string },
    /** Everything that must never appear in an answer to another school. */
    async traces() {
      const ids = await schoolRowIds(schoolId);
      const digits = [...phones, ...studentPhones].map((phone) => phone.slice(-10));
      return [mark, ...digits, ...ids];
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
