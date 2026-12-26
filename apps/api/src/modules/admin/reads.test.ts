import { randomUUID } from "node:crypto";
import { type Prisma, withPlatform, withSchool } from "@ds/db";
import { makePhone, makeWhatsapp } from "@ds/db/test";
import {
  adminMessagesSchema,
  adminTemplatesSchema,
  auditPageSchema,
  schoolDetailSchema,
  schoolListSchema,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { expect, it } from "vitest";
import { classroom } from "../trainer/fixtures.js";
import { adminFixture } from "./fixtures.js";

const { app, admin, call } = adminFixture();
const one = classroom();
const two = classroom();
const digest = "a".repeat(64);
const at = (minutes: number) => new Date(+now() - minutes * 60_000);

/** A message in the shape that the API writes. */
function message(
  studentId: string,
  schoolId: string,
  data: Partial<Prisma.MessageUncheckedCreateInput> = {},
) {
  return withSchool(schoolId, async (tx) => {
    const account = await tx.whatsappAccount.findFirst();
    return tx.message.create({
      data: {
        schoolId,
        studentId,
        generationId: account?.generationId,
        recipientDigest: digest,
        direction: "out",
        kind: "template",
        status: "queued",
        templateName: "lesson_completed",
        templateVersion: 1,
        params: { student: "Private name", amount: "₹9,876" },
        relatedType: "m7_tick",
        relatedId: randomUUID(),
        attemptNo: 1,
        sendAfter: now(),
        createdAt: now(),
        idempotencyKey: randomUUID(),
        ...data,
      },
    });
  });
}

it("lets only a signed-in admin read, and never keeps an answer", async () => {
  const { token } = await one.enroll();
  const owner = await withSchool(one.schoolId, (tx) =>
    tx.user.findFirstOrThrow({ where: { role: "owner" } }),
  );
  const session = await withSchool(one.schoolId, (tx) =>
    tx.authSession.findFirstOrThrow({ where: { userId: owner.id } }),
  );
  const ownerToken = await app.authCrypto.access({
    role: "owner",
    platform: session.platform,
    schoolId: one.schoolId,
    userId: owner.id,
    sessionId: session.id,
  });
  const id = one.schoolId;
  for (const path of [
    "schools",
    `schools/${id}`,
    "messages",
    `messages?schoolId=${id}&show=attention`,
    "jobs",
    "jobs?queue=push&page=1",
    "templates",
    "audit",
    `audit?schoolId=${id}&actorId=${id}&entity=student&entityId=${id}`,
  ]) {
    for (const bearer of [token, ownerToken])
      expect((await call("GET", path, undefined, bearer)).statusCode, path).toBe(403);
    expect((await call("GET", path, undefined, "")).statusCode, path).toBe(401);
    const outdated = await app.inject({
      url: `/v1/admin/${path}`,
      headers: { "x-app-version": "invalid", authorization: `Bearer ${admin.token}` },
    });
    expect(outdated.statusCode, path).toBe(426);
    const allowed = await call("GET", path);
    expect(allowed.statusCode, path).toBe(200);
    expect(allowed.headers["cache-control"], path).toBe("private, no-store");
    const extra = `${path}${path.includes("?") ? "&" : "?"}extra=1`;
    expect((await call("GET", extra)).statusCode, path).toBe(400);
    for (const method of ["POST", "PUT", "DELETE"] as const)
      if (path !== "schools")
        expect((await call(method, path, {})).statusCode, `${method} ${path}`).toBe(404);
  }
  for (const path of [
    `schools/${randomUUID()}`,
    `messages?cursor=${randomUUID()}`,
    `audit?cursor=${randomUUID()}`,
  ])
    expect((await call("GET", path)).statusCode, path).toBe(404);
  for (const path of [
    "schools/not-a-uuid",
    "messages?limit=0",
    "messages?limit=101",
    "messages?show=all",
    "messages?schoolId=1",
    "jobs?queue=heartbeat",
    "jobs?page=-1",
    "audit?entity=a;b",
    "audit?actorId=me",
  ])
    expect((await call("GET", path)).statusCode, path).toBe(400);
});

it("shows each school only its own numbers", async () => {
  const detail = async (id: string) =>
    schoolDetailSchema.parse((await call("GET", `schools/${id}`)).json());
  const empty = await detail(two.schoolId);
  expect(empty).toMatchObject({
    school: { id: two.schoolId, planStatus: "trial", readOnly: false },
    usage: {
      trainers: 0,
      students: 0,
      activeEnrollments: 0,
      lessons: 0,
      receipts: 0,
      messages: { sent: 0, failed: 0, skipped: 0 },
      phones: { owner: 0, trainers: 0 },
      failedPushes: 0,
    },
    whatsapp: { status: "disconnected", templates: [], quality: null },
    users: [{ name: "Owner", role: "owner", isActive: true }],
  });

  const before = await detail(one.schoolId);
  const { studentId, trainerId, enrollmentId, tick, request } = await one.enroll();
  expect((await request("POST", "ticks", tick(0))).statusCode).toBe(201);
  const paid = {
    enrollmentId,
    clientRequestId: randomUUID(),
    amountPaise: 12_345,
    mode: "cash",
    paidOn: "2027-01-04",
  };
  expect((await one.call("POST", "payments", paid)).statusCode).toBe(201);
  const ownerId = before.users.find((user) => user.role === "owner")?.id ?? "";
  await withSchool(one.schoolId, async (tx) => {
    const account = await makeWhatsapp(tx, one.schoolId, now(), {
      status: "action_needed",
      statusReason: "quality_low",
      qualityRating: "RED",
    });
    await tx.whatsappTemplate.updateMany({
      where: { name: "payment_receipt" },
      data: { status: "rejected", rejectReason: "INVALID_FORMAT" },
    });
    for (const userId of [ownerId, trainerId, trainerId])
      await makePhone(tx, { schoolId: one.schoolId, userId }, now());
    // A phone whose sign-in ended, and one from last month.
    const old = await makePhone(tx, { schoolId: one.schoolId, userId: trainerId }, now());
    await tx.authSession.update({
      where: { id: old.sessionId ?? "" },
      data: { revokedAt: now() },
    });
    const source = await tx.auditLog.create({
      data: {
        schoolId: one.schoolId,
        entity: "whatsapp_account",
        entityId: account.id,
        action: "whatsapp_action_needed",
        at: now(),
      },
    });
    for (const [kind, createdAt] of [
      ["whatsapp_action_needed", now()],
      ["message_failed", new Date(+now() - 8 * 86_400_000)],
    ] as const)
      await tx.pushEvent.create({
        data: {
          schoolId: one.schoolId,
          recipientId: ownerId,
          sourceId: source.id,
          kind,
          status: "failed",
          reason: "InvalidCredentials",
          createdAt,
        },
      });
  });
  await message(studentId, one.schoolId, { status: "read" });
  await message(studentId, one.schoolId, { status: "failed", errorCode: "meta_131026" });
  // Too old to count.
  const old = new Date(+now() - 31 * 86_400_000);
  await message(studentId, one.schoolId, { status: "delivered", createdAt: old });
  // Other tests in this file and the enrolment itself also left skipped messages.
  const skipped = await withSchool(one.schoolId, (tx) =>
    tx.message.count({ where: { status: "skipped" } }),
  );

  const after = await detail(one.schoolId);
  expect(after.usage).toEqual({
    trainers: before.usage.trainers + 1,
    students: before.usage.students + 1,
    activeEnrollments: before.usage.activeEnrollments + 1,
    lessons: before.usage.lessons + 1,
    receipts: before.usage.receipts + 1,
    messages: { sent: 1, failed: 1, skipped },
    phones: { owner: 1, trainers: 2 },
    failedPushes: 1,
    lastActiveAt: now().toISOString(),
  });
  expect(after.whatsapp).toMatchObject({
    status: "action_needed",
    reason: "quality_low",
    quality: "RED",
    billing: "confirmed",
    test: "passed",
    displayPhone: "+919999900000",
  });
  expect(after.whatsapp.templates).toHaveLength(5);
  expect(after.whatsapp.templates.find((t) => t.name === "payment_receipt")).toMatchObject({
    status: "rejected",
    reason: "INVALID_FORMAT",
  });
  expect(after.users.map((user) => user.role)).toContain("trainer");
  // The neighbour looks exactly as before.
  expect(await detail(two.schoolId)).toEqual(empty);

  // The list shows at a glance which school needs help.
  const statuses = new Map<string, string>();
  let cursor: string | null = "";
  while (cursor !== null) {
    const query: string = cursor ? `&cursor=${cursor}` : "";
    const list = schoolListSchema.parse((await call("GET", `schools?limit=100${query}`)).json());
    for (const school of list.items) statuses.set(school.id, school.whatsapp);
    cursor = list.nextCursor;
  }
  expect(statuses.get(one.schoolId)).toBe("action_needed");
  expect(statuses.get(two.schoolId)).toBe("disconnected");
});

it("lists messages across schools without private content", async () => {
  const mine = await one.enroll();
  const theirs = await two.enroll();
  await withSchool(two.schoolId, (tx) => makeWhatsapp(tx, two.schoolId, now()));
  // Newer than every row of other files and of earlier runs, so these come first.
  const future = new Date(Date.UTC(2060, 0) + Date.now());
  const same = { createdAt: future };
  const failed = await message(mine.studentId, one.schoolId, {
    ...same,
    status: "failed",
    errorCode: "meta_131026",
  });
  const uncertain = await message(theirs.studentId, two.schoolId, {
    ...same,
    uncertainAt: future,
    dispatchStartedAt: future,
    errorCode: "delivery_uncertain",
  });
  const skipped = await message(theirs.studentId, two.schoolId, {
    ...same,
    status: "skipped",
    skipReason: "opted_out",
  });
  const waiting = await message(mine.studentId, one.schoolId, same);
  const delivered = await message(theirs.studentId, two.schoolId, { ...same, status: "delivered" });
  // Neither a reply nor our own test message belongs in this log.
  for (const [schoolId, studentId] of [
    [one.schoolId, mine.studentId],
    [two.schoolId, theirs.studentId],
  ] as const)
    await withSchool(schoolId, (tx) =>
      tx.message.create({
        data: {
          schoolId,
          studentId,
          direction: "in",
          kind: "text",
          status: "delivered",
          body: "Private reply",
          createdAt: future,
        },
      }),
    );
  const list = async (query = "") => {
    const response = await call("GET", `messages?limit=100${query}`);
    expect(response.body).not.toMatch(/Private|₹|9,876|\+91|9999|recipient|student|Ravi/);
    // Rows of earlier runs can share this time, so look at these two schools only.
    return adminMessagesSchema
      .parse(response.json())
      .items.filter(
        (row) =>
          row.createdAt === future.toISOString() &&
          (row.schoolId === one.schoolId || row.schoolId === two.schoolId),
      );
  };
  const all = await list();
  // Equal times fall back to the ID, so the order is always the same.
  const ids = [failed, uncertain, skipped, waiting, delivered].map((m) => m.id);
  expect(all.map((row) => row.id)).toEqual([...ids].sort().reverse());
  expect(all.find((row) => row.id === failed.id)).toEqual({
    id: failed.id,
    schoolId: one.schoolId,
    schoolName: one.schoolId,
    createdAt: future.toISOString(),
    template: "lesson_completed",
    status: "failed",
    reason: "meta_131026",
    attempt: 1,
  });
  expect(all.find((row) => row.id === uncertain.id)?.status).toBe("uncertain");
  const only = async (query: string) => (await list(query)).map((row) => row.id).sort();
  expect(await only("&show=attention")).toEqual([failed.id, uncertain.id].sort());
  expect(await only("&show=skipped")).toEqual([skipped.id]);
  expect(await only("&show=waiting")).toEqual([waiting.id]);
  expect(await only("&show=sent")).toEqual([delivered.id]);
  expect(await only(`&schoolId=${one.schoolId}`)).toEqual([failed.id, waiting.id].sort());
  expect(await only(`&schoolId=${two.schoolId}&show=attention`)).toEqual([uncertain.id]);

  // One row per page reaches every row once, also when the times are equal.
  const paged: string[] = [];
  let next: string | null = null;
  for (let i = 0; i < 3; i++) {
    const query: string = `limit=1&schoolId=${two.schoolId}${next ? `&cursor=${next}` : ""}`;
    const page = adminMessagesSchema.parse((await call("GET", `messages?${query}`)).json());
    paged.push(...page.items.map((row) => row.id));
    next = page.nextCursor;
  }
  expect(paged).toEqual([uncertain.id, skipped.id, delivered.id].sort().reverse());

  // Page through one school while the last row of a page changes its status.
  const first = adminMessagesSchema.parse(
    (await call("GET", `messages?limit=1&show=attention&schoolId=${one.schoolId}`)).json(),
  );
  expect(first.items.map((row) => row.id)).toEqual([failed.id]);
  expect(first.nextCursor).toBe(failed.id);
  await withSchool(one.schoolId, (tx) =>
    tx.message.update({ where: { id: failed.id }, data: { status: "read", errorCode: null } }),
  );
  const older = await withSchool(one.schoolId, (tx) =>
    tx.message.count({ where: { status: "failed", createdAt: { lt: future } } }),
  );
  const rest = adminMessagesSchema.parse(
    (
      await call(
        "GET",
        `messages?limit=100&show=attention&schoolId=${one.schoolId}&cursor=${failed.id}`,
      )
    ).json(),
  );
  expect(rest.items).toHaveLength(older);
});

it("shows the wording of every template and where Meta has not approved it", async () => {
  const third = randomUUID();
  await withPlatform((tx) =>
    tx.school.create({ data: { id: third, name: "Left WhatsApp", receiptPrefix: "T" } }),
  );
  await withSchool(third, async (tx) => {
    await tx.user.create({
      data: {
        schoolId: third,
        role: "owner",
        name: "Owner",
        email: `${third}@example.test`,
        passwordHash: randomUUID(),
      },
    });
    await makeWhatsapp(tx, third, now(), { status: "disconnected" });
    await tx.whatsappTemplate.updateMany({ data: { status: "paused" } });
  });
  const { items } = adminTemplatesSchema.parse((await call("GET", "templates")).json());
  expect(items.map((item) => [item.name, item.hasReceipt])).toEqual([
    ["admission_receipt", true],
    ["admission_welcome", false],
    ["payment_receipt", true],
    ["lesson_completed", false],
    ["course_completed", false],
  ]);
  expect(items[3]?.text).toContain("lesson {{2}} of {{3}}");
  const receipt = items[2];
  expect(receipt?.counts.rejected).toBeGreaterThanOrEqual(1);
  expect(receipt?.open).toContainEqual({
    schoolId: one.schoolId,
    schoolName: one.schoolId,
    status: "rejected",
    reason: "INVALID_FORMAT",
  });
  // A school that disconnected can't act on its old templates.
  for (const item of items) expect(item.open.map((row) => row.schoolId)).not.toContain(third);
});

it("searches the audit log by school, person and record", async () => {
  const student = randomUUID();
  const entry = (
    { schoolId }: { schoolId: string },
    data: Partial<Prisma.AuditLogUncheckedCreateInput> = {},
  ) =>
    // Only the platform role can record a change made by an admin.
    withPlatform((tx) =>
      tx.auditLog.create({
        data: {
          schoolId,
          entity: "student",
          entityId: student,
          action: "update",
          at: at(1),
          ...data,
        },
      }),
    );
  const owner = await withSchool(one.schoolId, (tx) =>
    tx.user.findFirstOrThrow({ where: { role: "owner" } }),
  );
  const byOwner = await entry(one, { actorId: owner.id, after: { fields: ["phone"] } });
  const automatic = await entry(one, { at: at(2), after: { optedOut: true } });
  const byAdmin = await entry(one, { actorId: admin.id, at: at(3), entity: "school" });
  const elsewhere = await entry(two, { at: at(2) });
  const search = async (query: string) =>
    auditPageSchema.parse((await call("GET", `audit?${query}`)).json());
  const ids = async (query: string) => (await search(query)).items.map((item) => item.id);

  expect((await search(`entityId=${student}`)).items).toEqual([
    {
      id: byOwner.id,
      at: at(1).toISOString(),
      schoolId: one.schoolId,
      schoolName: one.schoolId,
      actor: { id: owner.id, name: "Owner", role: "owner" },
      action: "update",
      entity: "student",
      entityId: student,
      before: null,
      after: { fields: ["phone"] },
    },
    ...[automatic, elsewhere]
      .sort((a, b) => (a.id < b.id ? 1 : -1))
      .map((row) => expect.objectContaining({ id: row.id, actor: null })),
    expect.objectContaining({
      id: byAdmin.id,
      entity: "school",
      actor: { id: admin.id, name: "Test Support", role: "admin" },
    }),
  ]);
  expect(await ids(`entityId=${student}&schoolId=${two.schoolId}`)).toEqual([elsewhere.id]);
  expect(await ids(`entityId=${student}&actorId=${owner.id}`)).toEqual([byOwner.id]);
  expect(await ids(`entityId=${student}&entity=school`)).toEqual([byAdmin.id]);
  expect(await ids(`schoolId=${two.schoolId}&actorId=${owner.id}`)).toEqual([]);

  // One row per page still reaches every row exactly once.
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof search>> = await search(
      `entityId=${student}&limit=1${cursor ? `&cursor=${cursor}` : ""}`,
    );
    seen.push(...page.items.map((item) => item.id));
    cursor = page.nextCursor;
  } while (cursor);
  expect(seen).toHaveLength(4);
  expect(new Set(seen).size).toBe(4);
  // A cursor from another search is refused instead of skipping rows.
  expect(
    (await call("GET", `audit?entityId=${student}&entity=school&cursor=${byOwner.id}`)).statusCode,
  ).toBe(404);
});
