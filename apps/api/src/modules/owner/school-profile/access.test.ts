import { randomUUID } from "node:crypto";
import { type Prisma, withSchool } from "@ds/db";
import { now, setTestNow } from "@ds/shared/time";
import { expect, it } from "vitest";
import { classroom } from "../../trainer/fixtures.js";

const { app, schoolId, call, enroll } = classroom();
const set = (data: Prisma.SchoolUpdateInput) =>
  withSchool(schoolId, (tx) => tx.school.update({ where: { id: schoolId }, data }));
const access = async () => (await call("GET", "access")).json();

it("tells the owner why the school is read-only and since when", async () => {
  const open = { readOnly: false, reason: null, lastUsableDate: null };
  expect(await access()).toEqual(open);
  await set({ planStatus: "active", planExpiresAt: new Date("2027-01-05T00:00:00+05:30") });
  expect(await access()).toEqual(open);
  setTestNow("2027-01-04T06:05:00+05:30");
  // The nightly job has not run yet, but the plan already ended.
  await set({ planExpiresAt: now() });
  const ended = { readOnly: true, reason: "expired", lastUsableDate: "2027-01-04" };
  expect(await access()).toEqual(ended);
  await set({ planStatus: "expired" });
  expect(await access()).toEqual(ended);
  // An admin ended it early. The date on file is still ahead, so don't claim it passed.
  await set({ planExpiresAt: new Date("2027-02-01T00:00:00+05:30") });
  expect(await access()).toEqual({ ...ended, lastUsableDate: null });
  await set({ planStatus: "suspended", planExpiresAt: now() });
  expect(await access()).toEqual({ readOnly: true, reason: "suspended", lastUsableDate: null });
});

it("keeps an expired school readable and exportable", async () => {
  await set({ planStatus: "active", planExpiresAt: null });
  const { enrollmentId, studentId, request, token } = await enroll();
  await set({ planStatus: "expired" });
  for (const path of [
    "access",
    "settings",
    "students",
    `students/${studentId}`,
    `enrollments/${enrollmentId}/payments`,
    "fee-reports?view=monthly&period=2027-01",
  ])
    expect((await call("GET", path)).statusCode, path).toBe(200);
  const holiday = { date: "2027-01-06", reason: "Closed" };
  const payment = {
    enrollmentId,
    clientRequestId: randomUUID(),
    amountPaise: 100,
    mode: "cash",
    paidOn: "2027-01-04",
  };
  for (const [path, body] of [
    ["holidays", holiday],
    ["payments", payment],
  ] as const) {
    const refused = await call("POST", path, body);
    expect(refused.statusCode, path).toBe(403);
    expect(refused.json().error.code, path).toBe("SCHOOL_READ_ONLY");
  }
  const report = {
    view: "monthly",
    period: "2027-01",
    format: "pdf",
    clientRequestId: randomUUID(),
  };
  const exported = await call("POST", "fee-reports/exports", report);
  expect(exported.statusCode).toBe(202);
  const { id } = exported.json();
  expect((await call("GET", `fee-reports/exports/${id}`)).json()).toMatchObject({
    status: "pending",
  });

  // A trainer sees that the school is read-only, and nothing about plans.
  expect((await request("GET", "today")).json()).toMatchObject({ readOnly: true });
  expect((await call("GET", "access", undefined, token)).statusCode).toBe(403);
  const trainerPath = await app.inject({
    url: "/v1/trainer/access",
    headers: { authorization: `Bearer ${token}`, "x-app-version": "0.2.0" },
  });
  expect(trainerPath.statusCode).toBe(404);
});
