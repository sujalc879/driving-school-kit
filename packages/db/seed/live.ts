import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { defaultLessons } from "@ds/shared";
import { hash } from "@node-rs/argon2";
import { disconnectDatabase, findUserForLogin, withSchool } from "../src/index.js";

/**
 * Live Meta acceptance only. See docs/plans/M7-whatsapp.md, "Separate live acceptance".
 * One school with an owner, a trainer and a course, and no students. A real WhatsApp
 * message can therefore reach only a student whom the owner adds by hand. It refuses every
 * environment except the isolated live containers that .env.meta points to.
 */
const env = process.env;
const database = new URL(env.DATABASE_URL ?? "file:///");
assert(
  env.NODE_ENV === "development" &&
    database.host === "127.0.0.1:54349" &&
    database.username === "app_user" &&
    database.pathname === "/driving_school" &&
    !database.search &&
    env.REDIS_URL === "redis://127.0.0.1:63819" &&
    env.WHATSAPP_DRIVER === "meta" &&
    env.PUSH_DRIVER === "fake" &&
    env.STORAGE_DRIVER === "local",
  "Expected the live Meta test environment from .env.meta",
);

const schoolId = "dc500000-0000-4000-8007-000000000001";
const email = "owner-live@example.test";

async function create() {
  assert.equal(await findUserForLogin(email), null, "The live school already exists");
  const password = randomUUID();
  const passwordHash = await hash(password);
  await withSchool(schoolId, async (tx) => {
    await tx.school.create({
      data: { id: schoolId, name: "Live Test Driving School", receiptPrefix: "LIVE" },
    });
    await tx.user.create({
      data: { schoolId, email, name: "Live Owner", role: "owner", passwordHash },
    });
    // Synthetic. Trainers sign in by phone, and the product never sends them WhatsApp.
    await tx.user.create({
      data: {
        schoolId,
        name: "Live Trainer",
        role: "trainer",
        phoneE164: "+919999970001",
        passwordHash: await hash(randomUUID()),
        mustChangePassword: true,
      },
    });
    const course = await tx.course.create({
      data: { schoolId, name: "Manual car", feePaise: 650000 },
    });
    await tx.courseLesson.createMany({
      data: defaultLessons.map((title, i) => ({
        schoolId,
        courseId: course.id,
        title,
        seq: i + 1,
      })),
    });
  });
  console.log(JSON.stringify({ email, password }));
}

/** Statuses and counts only. No phone number, name, ID, phrase or message text. */
async function inspect() {
  const summary = await withSchool(schoolId, async (tx) => {
    const account = await tx.whatsappAccount.findFirst({
      select: {
        status: true,
        statusReason: true,
        driver: true,
        isCoexistence: true,
        billingStatus: true,
        qualityRating: true,
        testPassedAt: true,
      },
    });
    const templates = await tx.whatsappTemplate.findMany({
      select: { name: true, status: true, rejectReason: true },
      orderBy: { name: "asc" },
    });
    const messages = await tx.message.groupBy({
      by: ["direction", "relatedType", "templateName", "status", "skipReason", "errorCode"],
      _count: true,
      orderBy: [{ relatedType: "asc" }, { templateName: "asc" }, { status: "asc" }],
    });
    const callbacks = await tx.whatsappCallback.groupBy({
      by: ["kind", "status", "errorCode"],
      _count: true,
      orderBy: [{ kind: "asc" }, { status: "asc" }],
    });
    return {
      schools: await tx.school.count(),
      students: await tx.student.count(),
      optedIn: await tx.student.count({ where: { whatsappOptIn: true, optedOutAt: null } }),
      optedOut: await tx.student.count({ where: { optedOutAt: { not: null } } }),
      payments: await tx.payment.count(),
      connection: account
        ? { ...account, testPassedAt: account.testPassedAt !== null }
        : "not started",
      templates: templates.map((t) => [t.name, t.status, t.rejectReason].filter(Boolean).join(" ")),
      messages: messages.map((m) =>
        [
          m.direction,
          m.relatedType,
          m.templateName,
          m.status,
          m.skipReason ?? m.errorCode,
          m._count,
        ]
          .filter((part) => part !== null)
          .join(" "),
      ),
      callbacks: callbacks.map((c) =>
        [c.kind, c.status, c.errorCode, c._count].filter((part) => part !== null).join(" "),
      ),
    };
  });
  console.log(JSON.stringify(summary, null, 2));
}

const commands = { create, inspect };
const command = process.argv[2] ?? "";
try {
  assert(command in commands, `Use ${Object.keys(commands).join(" or ")}`);
  await commands[command as keyof typeof commands]();
} finally {
  await disconnectDatabase();
}
