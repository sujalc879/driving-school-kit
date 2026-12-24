import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { disconnectDatabase, type Message, type Prisma, withSchool } from "@ds/db";
import { fakeWebhook, openWhatsapp, whatsappSignature } from "@ds/integrations/whatsapp";
import { now } from "@ds/shared/time";

/**
 * Local walkthrough only. This plays Meta and the people who write to the demo school. Each
 * event is signed and posted to the running local webhook, exactly like a real one. Run it
 * through m4_disposable, as the M7 plan describes. It refuses every other environment.
 */
const { env } = process;
const database = new URL(env.DATABASE_URL ?? "file:///");
assert(
  env.NODE_ENV === "development" &&
    database.host === "127.0.0.1:54339" &&
    database.username === "app_user" &&
    database.pathname === "/driving_school" &&
    !database.search &&
    env.REDIS_URL === "redis://127.0.0.1:63809" &&
    env.API_PORT === "4104" &&
    env.WHATSAPP_DRIVER === "fake" &&
    env.PUSH_DRIVER === "fake" &&
    env.STORAGE_DRIVER === "local",
  "Expected the disposable walkthrough environment",
);
const secret = env.META_APP_SECRET ?? "";
assert(secret.length >= 32, "Export the META_APP_SECRET that the running API uses");

const schoolId = "dc500000-0000-4000-8001-000000000001"; // Deccan Demo Driving School
const aarav = "dc500000-0000-4000-8001-000000000101";
const tester = "+919999910900"; // Synthetic. Neither the school's number nor a student's.

type Value = Parameters<typeof fakeWebhook.envelope>[1];
async function post(value: Value) {
  const account = await withSchool(schoolId, (tx) => tx.whatsappAccount.findFirst());
  assert(account?.driver === "fake", "Connect the demo school in Settings first");
  const body = fakeWebhook.body(fakeWebhook.envelope(account, value));
  const response = await fetch("http://127.0.0.1:4104/v1/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Hub-Signature-256": whatsappSignature(Buffer.from(body), secret),
    },
    body,
  });
  assert.equal(response.status, 200, "The local webhook refused the event");
}
const report = ({ id, waMessageId }: Message, status: string, errors: object[] = []) =>
  post({
    statuses: [
      fakeWebhook.status(now(), {
        id: waMessageId,
        biz_opaque_callback_data: id,
        status,
        ...(errors.length ? { errors } : {}),
      }),
    ],
  });

/** The worker applies events after the webhook has answered. */
async function until<T>(what: string, read: () => Promise<T | null | false>): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const found = await read();
    if (found) return found;
    await pause(500);
  }
  throw new Error(`No ${what} after 30 seconds. Is the worker running?`);
}
const newest = (where: Prisma.MessageWhereInput) => () =>
  withSchool(schoolId, (tx) => tx.message.findFirst({ where, orderBy: { createdAt: "desc" } }));

const commands = {
  async confirm() {
    const test = await withSchool(schoolId, (tx) =>
      tx.whatsappAttempt.findFirst({ where: { kind: "test", stage: "pending" } }),
    );
    assert(test?.inputEnc, "Start the owner test in Settings first");
    const phrase = openWhatsapp(test.inputEnc, schoolId, "test", test.id);
    await post({ messages: [fakeWebhook.message(now(), { phone: tester }, phrase)] });
    const reply = await until("reply", newest({ relatedId: test.id, status: "sent" }));
    await report(reply, "delivered");
    await until("connection", () =>
      withSchool(schoolId, (tx) =>
        tx.whatsappAccount.findFirst({ where: { status: "connected" } }),
      ),
    );
  },
  async read() {
    const sent = await until(
      "sent lesson message",
      newest({ studentId: aarav, relatedType: "m7_tick", status: "sent" }),
    );
    await report(sent, "delivered");
    await report(sent, "read");
    await until("read receipt", newest({ id: sent.id, status: "read" }));
  },
  async fail() {
    const sent = await until(
      "sent receipt",
      newest({ studentId: aarav, relatedType: "m7_payment", status: "sent" }),
    );
    await report(sent, "failed", [{ code: 131026, title: "Message undeliverable" }]);
    await until("failure", newest({ id: sent.id, status: "failed" }));
  },
  async stop() {
    const { phoneE164: phone } = await withSchool(schoolId, (tx) =>
      tx.student.findUniqueOrThrow({ where: { id: aarav } }),
    );
    await post({ messages: [fakeWebhook.message(now(), { phone }, "STOP")] });
    await until("opt-out", () =>
      withSchool(schoolId, (tx) =>
        tx.student.findFirst({ where: { id: aarav, optedOutAt: { not: null } } }),
      ),
    );
  },
  async inspect() {},
};

/** Statuses and counts only. No phone number, phrase, code or message text. */
async function summary() {
  return withSchool(schoolId, async (tx) => {
    const account = await tx.whatsappAccount.findFirst();
    const messages = await tx.message.groupBy({
      by: ["relatedType", "templateName", "status", "skipReason", "errorCode"],
      _count: true,
      orderBy: [{ relatedType: "asc" }, { templateName: "asc" }, { status: "asc" }],
    });
    const callbacks = await tx.whatsappCallback.groupBy({
      by: ["kind", "status"],
      _count: true,
      orderBy: [{ kind: "asc" }, { status: "asc" }],
    });
    return {
      connection: account?.status ?? "disconnected",
      ownerTest: account?.testPassedAt ? "passed" : "not passed",
      optedOut: await tx.student.count({ where: { optedOutAt: { not: null } } }),
      payments: await tx.payment.count(),
      messages: messages.map((m) =>
        [m.relatedType, m.templateName, m.status, m.skipReason ?? m.errorCode, m._count]
          .filter((part) => part !== null)
          .join(" "),
      ),
      callbacks: callbacks.map((c) => `${c.kind} ${c.status} ${c._count}`),
    };
  });
}

const command = process.argv[2] ?? "";
try {
  assert(command in commands, `Use ${Object.keys(commands).join(", ")}`);
  await commands[command as keyof typeof commands]();
  console.log(JSON.stringify(await summary(), null, 2));
} finally {
  await disconnectDatabase();
}
