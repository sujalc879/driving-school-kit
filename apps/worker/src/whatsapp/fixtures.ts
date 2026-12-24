import { randomUUID } from "node:crypto";
import {
  type Message,
  type Prisma,
  type Student,
  type Tx,
  type WhatsappAccount,
  withSchool,
} from "@ds/db";
import { makeEnrollment, makeStudent, makeWhatsapp } from "@ds/db/test";
import {
  callbackKey,
  fakeWebhook,
  sealWhatsapp,
  webhookBatches,
  whatsappDigest,
} from "@ds/integrations/whatsapp";
import { receiptNumber } from "@ds/shared";
import type { WaInboundJob, WaJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { processCallback } from "./inbound.js";

type Value = Parameters<typeof fakeWebhook.envelope>[1];
export type ConnectedSchool = {
  schoolId: string;
  ownerId: string;
  trainerId: string;
  courseId: string;
  account: WhatsappAccount;
  within<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  student(data?: Prisma.StudentUncheckedUpdateInput): Promise<Student & { enrollmentId: string }>;
  /** A lesson message that is ready to send, unless `data` says otherwise. */
  message(
    to: Pick<Student, "id" | "phoneE164">,
    data?: Partial<Prisma.MessageUncheckedCreateInput>,
  ): Promise<Message>;
  /** Complete one lesson the way a tick does. Return the tick ID. */
  tick(student: { enrollmentId: string }, seq?: number, total?: number): Promise<string>;
  /** Record a payment with a pending original receipt. */
  payment(
    student: { enrollmentId: string },
    amountPaise?: number,
  ): Promise<{ id: string; receiptNo: string; fileId: string }>;
  /** Store a Meta-shaped value the way the webhook does. */
  store(value: Value, from?: Pick<WhatsappAccount, "wabaId" | "phoneNumberId">): Promise<string[]>;
  /** Store and process events in order, including the ones they release. */
  receive(value: Value): Promise<WaJob[]>;
  read(id: string): Promise<Message>;
  person(id: string): Promise<Student>;
};

let sequence = 0;
export const nextPhone = () => `+9199997${String(++sequence).padStart(5, "0")}`;

/** A school with an owner, a trainer and a course. */
export async function plainSchool() {
  const schoolId = randomUUID();
  return withSchool(schoolId, async (tx) => {
    await tx.school.create({
      data: { id: schoolId, name: "Demo Driving School", receiptPrefix: "TMS" },
    });
    const person = { schoolId, passwordHash: randomUUID() };
    const owner = await tx.user.create({
      data: { ...person, role: "owner", name: "Owner", email: `${schoolId}@example.test` },
    });
    const trainer = await tx.user.create({
      data: { ...person, role: "trainer", name: "Trainer", phoneE164: nextPhone() },
    });
    const course = await tx.course.create({ data: { schoolId, name: "Car", feePaise: 600000 } });
    return { schoolId, ownerId: owner.id, trainerId: trainer.id, courseId: course.id };
  });
}

/** Add a verified fake connection. */
export async function connectedSchool(): Promise<ConnectedSchool> {
  const ids = await plainSchool();
  const { schoolId } = ids;
  const account = await withSchool(schoolId, async (tx) => {
    const created = await makeWhatsapp(tx, schoolId, now());
    return tx.whatsappAccount.update({
      where: { id: created.id },
      data: {
        businessTokenEnc: sealWhatsapp("token", schoolId, "token", created.generationId ?? ""),
      },
    });
  });
  const within = <T>(work: (tx: Tx) => Promise<T>) => withSchool(schoolId, work);

  const student: ConnectedSchool["student"] = (data = {}) =>
    within(async (tx) => {
      const { id } = await makeStudent(tx, schoolId, nextPhone());
      const enrollment = await makeEnrollment(tx, {
        schoolId,
        studentId: id,
        courseId: ids.courseId,
        trainerId: ids.trainerId,
      });
      const row = await tx.student.update({
        where: { id },
        data: { whatsappOptIn: true, optInAt: now(), ...data },
      });
      return { ...row, enrollmentId: enrollment.id };
    });
  const message: ConnectedSchool["message"] = (to, data = {}) =>
    within((tx) =>
      tx.message.create({
        data: {
          schoolId,
          studentId: to.id,
          generationId: account.generationId,
          recipientDigest: whatsappDigest(to.phoneE164, schoolId, "recipient"),
          direction: "out",
          kind: "template",
          status: "queued",
          templateName: "lesson_completed",
          templateVersion: 1,
          params: { student: "Ravi", done: 1, total: 3, lesson_title: "Controls", remaining: 2 },
          relatedType: "m7_tick",
          relatedId: randomUUID(),
          attemptNo: 1,
          sendAfter: now(),
          createdAt: now(),
          idempotencyKey: randomUUID(),
          ...data,
        },
      }),
    );
  const tick: ConnectedSchool["tick"] = ({ enrollmentId }, seq = 1, total = 3) =>
    within(async (tx) => {
      const { id } = await tx.auditLog.create({
        data: { schoolId, entity: "lesson_tick", entityId: randomUUID(), action: "create" },
      });
      await tx.enrollmentLesson.create({
        data: {
          schoolId,
          enrollmentId,
          seq,
          title: `Lesson ${seq}`,
          completedAt: now(),
          completedBy: ids.trainerId,
          activeTickId: id,
        },
      });
      const status = seq === total ? "completed" : "active";
      await tx.enrollment.update({ where: { id: enrollmentId }, data: { status } });
      return id;
    });
  let receipts = 0;
  const payment: ConnectedSchool["payment"] = ({ enrollmentId }, amountPaise = 30000) =>
    within(async (tx) => {
      const receiptNo = receiptNumber("TMS", "2026-27", ++receipts);
      const { id } = await tx.payment.create({
        data: {
          schoolId,
          enrollmentId,
          receiptNo,
          amountPaise,
          mode: "cash",
          paidOn: new Date("2027-01-04"),
          recordedBy: ids.ownerId,
          clientRequestId: randomUUID(),
          createdAt: now(),
        },
      });
      const file = await tx.receiptFile.create({
        data: {
          schoolId,
          paymentId: id,
          kind: "original",
          createdAt: now(),
          renderInput: {
            version: 1,
            origin: "payment",
            schoolName: "Demo Driving School",
            address: null,
            studentName: "Ravi",
            courseName: "Car",
            feePaise: 100000,
            discountPaise: 0,
            paidPaise: amountPaise,
            balancePaise: 100000 - amountPaise,
          },
        },
      });
      return { id, receiptNo, fileId: file.id };
    });
  const store: ConnectedSchool["store"] = async (value, from = account) => {
    const body = fakeWebhook.body(fakeWebhook.envelope(from, value));
    const events = webhookBatches(JSON.parse(body)).flatMap((batch) => batch.events);
    return within(async (tx) => {
      const stored: string[] = [];
      for (const event of events) {
        const id = randomUUID();
        const [row] = await tx.whatsappCallback.createManyAndReturn({
          data: {
            id,
            schoolId,
            accountId: account.id,
            generationId: account.generationId ?? "",
            kind: event.kind,
            eventKey: callbackKey(event),
            payloadEnc: sealWhatsapp(JSON.stringify(event), schoolId, "callback", id),
            createdAt: now(),
          },
          skipDuplicates: true,
        });
        if (row) stored.push(row.id);
      }
      return stored;
    });
  };
  const receive: ConnectedSchool["receive"] = async (value) => {
    const queue: WaInboundJob[] = (await store(value)).map((callbackId) => ({
      schoolId,
      callbackId,
    }));
    const others: WaJob[] = [];
    for (let job = queue.shift(); job; job = queue.shift())
      for (const next of await processCallback(job, true)) {
        if ("callbackId" in next) queue.push(next);
        else others.push(next);
      }
    return others;
  };
  const read: ConnectedSchool["read"] = (id) =>
    within((tx) => tx.message.findUniqueOrThrow({ where: { id } }));
  const person: ConnectedSchool["person"] = (id) =>
    within((tx) => tx.student.findUniqueOrThrow({ where: { id } }));
  return {
    ...ids,
    account,
    within,
    student,
    message,
    tick,
    payment,
    store,
    receive,
    read,
    person,
  };
}
