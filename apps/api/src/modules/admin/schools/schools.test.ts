import { randomUUID } from "node:crypto";
import { type Tx, type User, withPlatform, withSchool } from "@ds/db";
import { createSchoolResponseSchema, schoolListSchema } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { hash, verify } from "@node-rs/argon2";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../../../server.js";
import { startSession } from "../../auth/session.js";
import { createSchool, updateSchool } from "./service.js";

const adminPath = "/v1/admin/schools";
const profilePath = "/v1/owner/school-profile";
const marker = randomUUID().slice(0, 12);
const receiptPrefix = `M2-${marker}`;
const tempPassword = randomUUID();
const headers = { "x-app-version": "0.2.0" };
const beforeCutoff = "2026-12-08T23:59:58+05:30";
const atCutoff = "2026-12-09T00:00:00+05:30";
let app: ReturnType<typeof buildApp>;
let admin: User, adminBearer: string;
let heldRequest: (() => void) | undefined;
let passwordHash: string;

function data(label: string) {
  return {
    name: label,
    receiptPrefix,
    planStatus: "active" as const,
    expiryDate: null,
    owner: {
      name: "Test Owner",
      email: `${randomUUID()}@example.test`,
      temporaryPassword: tempPassword,
    },
  };
}

function request(
  method: "GET" | "POST" | "PATCH",
  url: string,
  bearer: string,
  payload?: object,
  extra?: Record<string, string>,
) {
  return app.inject({
    method,
    url,
    headers: { ...headers, authorization: `Bearer ${bearer}`, ...extra },
    payload,
  });
}

function bearer(tx: Tx, user: User) {
  return startSession(tx, app.authCrypto, user, user.role === "admin" ? "web" : "android").then(
    (session) => session.accessToken,
  );
}

async function ownerFixture(name: string) {
  const input = data(name);
  const provision = await request("POST", adminPath, adminBearer, input);
  expect(provision.statusCode).toBe(201);
  const { school, ownerId } = createSchoolResponseSchema.parse(provision.json());
  const token = await withSchool(school.id, async (tx) => {
    const user = await tx.user.update({
      where: { id: ownerId },
      data: { mustChangePassword: false },
    });
    return bearer(tx, user);
  });
  return { schoolId: school.id, ownerId, token };
}

beforeAll(async () => {
  setTestNow(beforeCutoff);
  app = buildApp();
  app.addHook("preHandler", async (req) => {
    if (req.headers["x-wait-for-plan"] === marker) heldRequest?.();
  });
  await app.ready();
  passwordHash = await hash(tempPassword);
  admin = await withPlatform((tx) =>
    tx.user.create({
      data: {
        role: "admin",
        name: "Schools test admin",
        email: `admin-${marker}@example.test`,
        passwordHash,
      },
    }),
  );
  adminBearer = await withPlatform((tx) => bearer(tx, admin));
});

afterAll(async () => {
  try {
    await withPlatform(async (tx) => {
      const schools = await tx.school.findMany({ where: { receiptPrefix }, select: { id: true } });
      const ids = schools.map((s) => s.id);
      await tx.auditLog.deleteMany({ where: { schoolId: { in: ids } } });
      await tx.user.deleteMany({ where: { schoolId: { in: ids } } });
      await tx.school.deleteMany({ where: { id: { in: ids } } });
      if (admin) await tx.user.deleteMany({ where: { id: admin.id } });
    });
  } finally {
    setTestNow(null);
    await app?.close();
  }
});

it("provisions one owner and audits committed admin actions", async () => {
  const input = data("Test Motor School");
  const results = await Promise.all([
    request("POST", adminPath, adminBearer, input),
    request("POST", adminPath, adminBearer, input),
  ]);
  expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  const success = results.find((r) => r.statusCode === 201);
  const { school, ownerId } = createSchoolResponseSchema.parse(success?.json());
  expect(school).toMatchObject({ name: input.name, readOnly: false });
  expect(results.find((r) => r.statusCode === 409)?.json()).toMatchObject({
    error: { code: "ALREADY_EXISTS" },
  });
  expect(
    await withPlatform((tx) => tx.school.count({ where: { receiptPrefix, name: input.name } })),
  ).toBe(1);
  await withSchool(school.id, async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: ownerId } });
    expect(user).toMatchObject({ schoolId: school.id, role: "owner", mustChangePassword: true });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verify(user.passwordHash, tempPassword)).toBe(true);
    const audits = await tx.auditLog.findMany();
    expect(audits).toHaveLength(2);
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          schoolId: school.id,
          actorId: admin.id,
          action: "create",
          entity: "school",
          entityId: school.id,
        }),
        expect.objectContaining({
          schoolId: school.id,
          actorId: admin.id,
          action: "create",
          entity: "user",
          entityId: ownerId,
          after: { role: "owner", mustChangePassword: true },
        }),
      ]),
    );
    for (const sensitive of [tempPassword, input.owner.email, user.passwordHash]) {
      expect(JSON.stringify(audits)).not.toContain(sensitive);
      expect(success?.body).not.toContain(sensitive);
    }
  });
  expect(
    (await request("POST", adminPath, adminBearer, { ...input, schoolId: school.id })).statusCode,
  ).toBe(400);
  expect(
    (
      await request("POST", adminPath, adminBearer, {
        ...input,
        owner: { name: "No identity", temporaryPassword: tempPassword },
      })
    ).statusCode,
  ).toBe(400);
  expect((await request("PATCH", `${adminPath}/${school.id}`, adminBearer, {})).statusCode).toBe(
    400,
  );
  expect(
    (await request("PATCH", `${adminPath}/${randomUUID()}`, adminBearer, { planStatus: "active" }))
      .statusCode,
  ).toBe(404);
});

it("rolls back provisioning when the audit cannot be written", async () => {
  const { owner, ...school } = data("Audit rollback school");
  await expect(
    withPlatform((tx) => createSchool(tx, school, owner, passwordHash, randomUUID(), now())),
  ).rejects.toThrow();
  expect(
    await withPlatform((tx) => tx.school.count({ where: { name: school.name, receiptPrefix } })),
  ).toBe(0);
  expect(
    await withPlatform((tx) => tx.user.findUnique({ where: { email: owner.email } })),
  ).toBeNull();
});

it("paginates schools in a stable order and rejects invalid cursors", async () => {
  await ownerFixture("Pagination school A");
  await ownerFixture("Pagination school B");
  const first = schoolListSchema.parse(
    (await request("GET", `${adminPath}?limit=1`, adminBearer)).json(),
  );
  expect(first.items).toHaveLength(1);
  expect(first.nextCursor).toBeTruthy();
  const second = schoolListSchema.parse(
    (await request("GET", `${adminPath}?limit=1&cursor=${first.nextCursor}`, adminBearer)).json(),
  );
  expect(second.items).toHaveLength(1);
  expect(first.items[0]?.id.localeCompare(second.items[0]?.id ?? "")).toBeLessThan(0);
  expect((await request("GET", `${adminPath}?limit=101`, adminBearer)).statusCode).toBe(400);
  expect((await request("GET", `${adminPath}?cursor=bad`, adminBearer)).statusCode).toBe(400);
});

it("isolates school reads and rejects expired writes in the same transaction", async () => {
  setTestNow(beforeCutoff);
  const a = await ownerFixture("One school");
  const b = await ownerFixture("Other school");
  const trainer = await withSchool(a.schoolId, async (tx) =>
    bearer(
      tx,
      await tx.user.create({
        data: {
          name: "Trainer",
          schoolId: a.schoolId,
          role: "trainer",
          phoneE164: "+919999990202",
          passwordHash,
        },
      }),
    ),
  );
  for (const token of [trainer, a.token]) {
    expect((await request("GET", adminPath, token)).statusCode).toBe(403);
    expect((await request("POST", adminPath, token, data("Denied"))).statusCode).toBe(403);
    expect(
      (await request("PATCH", `${adminPath}/${b.schoolId}`, token, { planStatus: "suspended" }))
        .statusCode,
    ).toBe(403);
  }
  for (const token of [trainer, adminBearer]) {
    expect((await request("GET", profilePath, token)).statusCode).toBe(403);
    expect((await request("PATCH", profilePath, token, { name: "Denied" })).statusCode).toBe(403);
  }
  expect((await request("GET", `${profilePath}/${b.schoolId}`, a.token)).statusCode).toBe(404);
  expect((await request("GET", `${profilePath}?schoolId=${b.schoolId}`, a.token)).statusCode).toBe(
    400,
  );
  expect(
    (await request("PATCH", profilePath, a.token, { schoolId: b.schoolId, name: "Foreign" }))
      .statusCode,
  ).toBe(400);
  const updatePlan = (input: object) =>
    request("PATCH", `${adminPath}/${a.schoolId}`, adminBearer, input);
  const save = (name: string) => request("PATCH", profilePath, a.token, { name });
  expect((await updatePlan({ expiryDate: "2026-12-08" })).json()).toMatchObject({
    expiryDate: "2026-12-08",
    readOnly: false,
  });
  expect((await save("Saved before midnight")).json()).toEqual({
    name: "Saved before midnight",
    readOnly: false,
  });
  expect((await request("GET", profilePath, b.token)).json()).toEqual({
    name: "Other school",
    readOnly: false,
  });
  setTestNow(atCutoff);
  const newToken = await withSchool(a.schoolId, async (tx) =>
    bearer(tx, await tx.user.findUniqueOrThrow({ where: { id: a.ownerId } })),
  );
  for (const token of [a.token, newToken]) {
    expect((await request("GET", profilePath, token)).json()).toEqual({
      name: "Saved before midnight",
      readOnly: true,
    });
    const denied = await request("PATCH", profilePath, token, { name: "Forbidden at midnight" });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error).toMatchObject({
      code: "SCHOOL_READ_ONLY",
      message: "This school is read-only",
    });
  }
  expect(
    await withSchool(a.schoolId, (tx) => tx.auditLog.count({ where: { actorId: a.ownerId } })),
  ).toBe(1);
  expect((await updatePlan({ planStatus: "expired" })).json()).toMatchObject({ readOnly: true });
  expect((await updatePlan({ expiryDate: "2026-12-12" })).json()).toMatchObject({
    planStatus: "active",
    readOnly: false,
  });
  expect((await save("Reactivated")).statusCode).toBe(200);
  expect((await updatePlan({ planStatus: "suspended" })).json()).toMatchObject({ readOnly: true });
  expect((await updatePlan({ expiryDate: null })).json()).toMatchObject({
    planStatus: "suspended",
    readOnly: true,
  });
  expect((await save("Forbidden during suspension")).statusCode).toBe(403);
  expect((await updatePlan({ planStatus: "active" })).json()).toMatchObject({
    planStatus: "active",
    expiryDate: null,
    readOnly: false,
  });
  expect((await request("GET", profilePath, a.token)).json()).toEqual({
    name: "Reactivated",
    readOnly: false,
  });
});

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("rechecks the plan after a concurrent suspension commits", async () => {
  const { schoolId, token } = await ownerFixture("Concurrent plan");
  const locked = signal();
  const release = signal();
  const reachedHandler = signal();
  heldRequest = reachedHandler.resolve;
  const adminWrite = withPlatform(async (tx) => {
    await updateSchool(tx, schoolId, { planStatus: "suspended" }, admin.id, now());
    locked.resolve();
    await release.promise;
  });
  try {
    await locked.promise;
    const ownerSave = request(
      "PATCH",
      profilePath,
      token,
      { name: "Cannot save" },
      { "x-wait-for-plan": marker },
    ).then((res) => res);
    await reachedHandler.promise;
    release.resolve();
    await adminWrite;
    expect((await ownerSave).statusCode).toBe(403);
    expect((await request("GET", profilePath, token)).json()).toEqual({
      name: "Concurrent plan",
      readOnly: true,
    });
    const audits = await withSchool(schoolId, (tx) =>
      tx.auditLog.findMany({ where: { action: "update" } }),
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: admin.id,
      before: { planStatus: "active", expiryDate: null },
      after: { planStatus: "suspended", expiryDate: null },
    });
  } finally {
    release.resolve();
    heldRequest = undefined;
    await adminWrite;
  }
});
