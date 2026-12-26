import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { withUnscopedUser } from "../src/client.js";
import type { Prisma } from "../src/generated/prisma/client.js";
import {
  disconnectDatabase,
  mapDatabaseError,
  releaseDeviceToken,
  withPlatform,
  withSchool,
} from "../src/index.js";
import { makeSchool, resetTestDb } from "./helpers.js";

const at = new Date("2027-01-04T03:00:00Z");
type School = { schoolId: string; userId: string };
let a: School;
let b: School;

async function school(): Promise<School> {
  const { id: schoolId } = await withPlatform((tx) => makeSchool(tx, "Test school"));
  const owner = await withSchool(schoolId, (tx) =>
    tx.user.create({
      data: {
        schoolId,
        role: "owner",
        name: "Owner",
        email: `${schoolId}@example.test`,
        passwordHash: randomUUID(),
      },
    }),
  );
  return { schoolId, userId: owner.id };
}
beforeAll(async () => {
  await resetTestDb();
  a = await school();
  b = await school();
});
afterAll(async () => {
  try {
    await resetTestDb();
  } finally {
    await disconnectDatabase();
  }
});

it("moves a token between schools without showing it", async () => {
  const save = ({ schoolId, userId }: School, expoPushToken: string, release = true) =>
    withSchool(schoolId, async (tx) => {
      if (release) expect(await releaseDeviceToken(tx, expoPushToken)).toBeUndefined();
      return tx.deviceToken.create({
        data: { schoolId, userId, platform: "android", appVersion: "0.2.0", expoPushToken },
      });
    });
  const tokens = ({ schoolId }: School) =>
    withSchool(schoolId, async (tx) =>
      (await tx.deviceToken.findMany({ orderBy: { expoPushToken: "asc" } })).map(
        (d) => d.expoPushToken,
      ),
    );
  await save(a, "phone-1");
  await save(a, "phone-2");
  await save(b, "phone-3");
  expect(await tokens(a)).toEqual(["phone-1", "phone-2"]);
  expect(await tokens(b)).toEqual(["phone-3"]);

  // Without the handover the other school's hidden row blocks this phone for good.
  await expect(save(b, "phone-1", false)).rejects.toMatchObject({ code: "P2002" });
  expect(await tokens(a)).toEqual(["phone-1", "phone-2"]);

  await save(b, "phone-1");
  expect(await tokens(a)).toEqual(["phone-2"]);
  expect(await tokens(b)).toEqual(["phone-1", "phone-3"]);
  // Only the exact token counts. Nothing like it is touched.
  await withSchool(b.schoolId, async (tx) => {
    for (const other of ["", "phone-%", "phone", " phone-2", "PHONE-2"])
      await releaseDeviceToken(tx, other);
  });
  expect(await tokens(a)).toEqual(["phone-2"]);
  // A failed sign-in keeps the previous registration.
  await expect(
    withSchool(b.schoolId, async (tx) => {
      await releaseDeviceToken(tx, "phone-2");
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(await tokens(a)).toEqual(["phone-2"]);
  expect(await withUnscopedUser((tx) => tx.deviceToken.count())).toBe(0);
});

it("refuses every write and row lock in a read-only school transaction", async () => {
  const { schoolId } = a;
  const read = <T>(work: Parameters<typeof withSchool<T>>[1]) =>
    withSchool(schoolId, work, { readOnly: true, operation: "test.read" });
  const before = await withSchool(schoolId, (tx) => tx.school.findFirstOrThrow());
  expect(await read((tx) => tx.school.findMany())).toEqual([before]);
  const warnings: string[] = [];
  const onWarning = (warning: Error) => warnings.push(warning.message);
  process.on("warning", onWarning);
  try {
    for (const work of [
      (tx) => tx.school.update({ where: { id: schoolId }, data: { name: "Changed" } }),
      (tx) => tx.user.deleteMany(),
      (tx) => tx.$executeRaw`UPDATE schools SET name = 'Changed'`,
      (tx) => tx.$queryRaw`SELECT id FROM schools FOR UPDATE`,
      (tx) => releaseDeviceToken(tx, "phone-2"),
      (tx) =>
        tx.auditLog.create({
          data: { schoolId, entity: "school", entityId: schoolId, action: "update" },
        }),
    ] satisfies Parameters<typeof withSchool<unknown>>[1][]) {
      const failure = await read<unknown>(work).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      expect(mapDatabaseError(failure)?.code).toBe("FORBIDDEN");
    }
    // Nothing inside the transaction can turn writes back on.
    await expect(read((tx) => tx.$executeRaw`SET TRANSACTION READ WRITE`)).rejects.toThrow();
    // A write that slips into a read is a bug, so say where it happened.
    await expect.poll(() => warnings.length).toBeGreaterThanOrEqual(6);
    expect(warnings[0]).toContain("test.read");
  } finally {
    process.off("warning", onWarning);
  }
  expect(await withSchool(schoolId, (tx) => tx.school.findFirstOrThrow())).toEqual(before);
  expect(await withSchool(schoolId, (tx) => tx.user.count())).toBe(1);
  expect(await withSchool(schoolId, (tx) => tx.auditLog.count())).toBe(0);
  // The setting ends with its transaction, even on a pooled connection.
  await withSchool(schoolId, (tx) =>
    tx.school.update({ where: { id: schoolId }, data: { name: before.name } }),
  );
});

it("keeps a reason and Expo's tickets only on the outcome they belong to", async () => {
  const { schoolId, userId } = a;
  const { id } = await withSchool(schoolId, async (tx) => {
    const source = await tx.auditLog.create({
      data: { schoolId, entity: "message", entityId: randomUUID(), action: "message_failed" },
    });
    return tx.pushEvent.create({
      data: { schoolId, recipientId: userId, sourceId: source.id, kind: "message_failed" },
    });
  });
  const set = (data: Prisma.PushEventUncheckedUpdateInput) =>
    withSchool(schoolId, (tx) => tx.pushEvent.update({ where: { id }, data }));
  const tickets = [{ deviceId: randomUUID(), ticket: "ticket-1" }];
  for (const [data, check] of [
    [{ reason: "no_device" }, "reason"],
    [{ status: "recorded", recordedAt: at, reason: "no_device" }, "reason"],
    [{ status: "failed", reason: '"ExponentPushToken[abc]" is not registered' }, "reason"],
    [{ status: "failed", reason: "" }, "reason"],
    [{ tickets }, "tickets"],
    [{ status: "failed", tickets }, "tickets"],
    [{ status: "recorded", tickets }, "tickets"],
    [{ status: "recorded", recordedAt: at, tickets: { ticket: "1" } }, "tickets"],
  ] as const)
    await expect(set(data), JSON.stringify(data)).rejects.toThrow(
      new RegExp(`push_events_${check}_check`),
    );
  await set({ status: "skipped", reason: "no_device" });
  await set({ status: "recorded", recordedAt: at, reason: null, tickets });
  await set({ status: "failed", tickets: undefined, reason: "InvalidCredentials" }).then(
    () => expect.unreachable("Tickets must go with the recorded state"),
    (error) => expect(String(error)).toMatch(/push_events_tickets_check/),
  );
});
