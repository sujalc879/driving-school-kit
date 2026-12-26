import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Prisma, withPlatform, withSchool } from "@ds/db";
import { resetTestDb } from "@ds/db/test";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { expireSchools } from "./subscriptions.js";

const failing = vi.hoisted(() => new Set<string>());
vi.mock("@ds/db", async (load) => {
  const actual = await load<typeof import("@ds/db")>();
  const withSchool: typeof actual.withSchool = (id, ...rest) =>
    failing.has(id)
      ? Promise.reject(new Error("database trouble"))
      : actual.withSchool(id, ...rest);
  return { ...actual, withSchool };
});

// The last usable day is 8 December, so the plan ends at midnight in India.
const cutoff = "2026-12-09T00:00:00+05:30";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(cutoff);
});
afterEach(() => {
  failing.clear();
  setTestNow(null);
});
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

type Plan = Pick<Prisma.SchoolUncheckedCreateInput, "planStatus" | "planExpiresAt">;
const ended = new Date(cutoff);
function school(plan: Plan) {
  const id = randomUUID();
  return withPlatform(async (tx) => {
    await tx.school.create({ data: { id, name: "Plan test", receiptPrefix: "PLAN", ...plan } });
    return id;
  });
}
const status = (id: string) =>
  withPlatform(async (tx) => (await tx.school.findUniqueOrThrow({ where: { id } })).planStatus);
const audit = (id: string) =>
  withPlatform((tx) => tx.auditLog.findMany({ where: { schoolId: id } }));

it("expires each due school once, at midnight in India", async () => {
  const trial = await school({ planStatus: "trial", planExpiresAt: ended });
  const active = await school({ planStatus: "active", planExpiresAt: new Date(+ended - 1) });
  const others = [
    [await school({ planStatus: "active", planExpiresAt: new Date(+ended + 1) }), "active"],
    [await school({ planStatus: "trial", planExpiresAt: null }), "trial"],
    // An admin's decision stays until an admin changes it.
    [await school({ planStatus: "suspended", planExpiresAt: ended }), "suspended"],
    [await school({ planStatus: "expired", planExpiresAt: ended }), "expired"],
  ] as const;
  setTestNow("2026-12-08T23:59:59.998+05:30");
  await expireSchools();
  expect(await status(trial)).toBe("trial");
  expect(await status(active)).toBe("active");

  setTestNow(cutoff);
  await Promise.all([expireSchools(), expireSchools()]);
  await expireSchools();
  expect(await status(trial)).toBe("expired");
  expect(await status(active)).toBe("expired");
  expect(await audit(trial)).toMatchObject([
    {
      actorId: null,
      entity: "school",
      entityId: trial,
      action: "expire",
      before: { planStatus: "trial", expiryDate: "2026-12-08" },
      after: { planStatus: "expired", expiryDate: "2026-12-08" },
      at: now(),
    },
  ]);
  expect(await audit(active)).toHaveLength(1);
  for (const [id, unchanged] of others) {
    expect(await status(id)).toBe(unchanged);
    expect(await audit(id)).toEqual([]);
  }
});

it("lets an admin who extends or suspends at the same moment win", async () => {
  const extended = await school({ planStatus: "active", planExpiresAt: ended });
  const suspended = await school({ planStatus: "active", planExpiresAt: ended });
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const admin = withPlatform(async (tx) => {
    await tx.school.update({
      where: { id: extended },
      data: { planExpiresAt: new Date("2027-01-01T00:00:00+05:30") },
    });
    await tx.school.update({ where: { id: suspended }, data: { planStatus: "suspended" } });
    locked();
    await held;
  });
  await started;
  // The job still reads the old plans, and then waits for the admin's locks.
  const job = expireSchools();
  await new Promise((resolve) => setTimeout(resolve, 150));
  release();
  await Promise.all([admin, job]);
  expect(await status(extended)).toBe("active");
  expect(await status(suspended)).toBe("suspended");
  expect(await audit(extended)).toEqual([]);
  expect(await audit(suspended)).toEqual([]);
});

it("continues after one school fails and finishes it on the next try", async () => {
  const ids = [];
  for (let i = 0; i < 3; i++)
    ids.push(await school({ planStatus: "active", planExpiresAt: ended }));
  const [first, middle, last] = ids.sort();
  if (!first || !middle || !last) throw Error("Missing schools");
  failing.add(middle);
  await expect(expireSchools()).rejects.toThrow("Subscription expiry is incomplete");
  expect(await Promise.all([first, middle, last].map(status))).toEqual([
    "expired",
    "active",
    "expired",
  ]);
  failing.clear();
  await expireSchools();
  expect(await status(middle)).toBe("expired");
  expect(await withSchool(first, (tx) => tx.auditLog.count())).toBe(1);
});
