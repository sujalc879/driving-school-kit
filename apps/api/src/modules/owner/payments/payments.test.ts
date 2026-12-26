import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { takeReceiptNumber, withSchool } from "@ds/db";
import { makeEnrollment, makeStudent } from "@ds/db/test";
import * as storage from "@ds/integrations/storage";
import { receiptNumber } from "@ds/shared";
import { paymentPageSchema, recordedSchema } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { expect, it, vi } from "vitest";
import { afterCommit, collectJobs } from "../../../plugins/after-commit.js";
import { startSession } from "../../auth/session.js";
import { fixture, trainerPhone } from "../fixtures.js";
import { recordPayment } from "./service.js";

const a = fixture(),
  b = fixture();
async function setup({ schoolId } = a) {
  const phoneE164 = await trainerPhone();
  return withSchool(schoolId, async (tx) => {
    const student = await makeStudent(tx, schoolId, "+919999980003");
    const trainer = await tx.user.create({
      data: { schoolId, name: "Test", role: "trainer", phoneE164, passwordHash: randomUUID() },
    });
    const course = await tx.course.create({ data: { schoolId, name: "Car", feePaise: 100000 } });
    return makeEnrollment(tx, {
      schoolId,
      studentId: student.id,
      trainerId: trainer.id,
      courseId: course.id,
    });
  });
}
const cash = (enrollmentId: string, amountPaise = 1000) => ({
  enrollmentId,
  clientRequestId: randomUUID(),
  paidOn: "2027-01-04",
  mode: "cash" as const,
  amountPaise,
});
it("records one numbered cash payment", async () => {
  const e = await setup();
  const response = await a.call("POST", "payments", cash(e.id));
  expect(response.statusCode).toBe(201);
  expect(recordedSchema.parse(response.json()).receiptNo).toBe("M3/2026-27/0001");
});

const race = fixture(),
  second = fixture(),
  exact = fixture(),
  dates = fixture(),
  limited = fixture();
const history = (id: string) => `enrollments/${id}/payments`;
it("numbers twenty competing payments without gaps", async () => {
  const e = await setup(race),
    other = await setup(second);
  const inputs = Array.from({ length: 20 }, () => cash(e.id));
  const responses = await Promise.all(inputs.map((input) => race.call("POST", "payments", input)));
  const output = responses.map((r) => {
    expect(r.statusCode).toBe(201);
    return recordedSchema.parse(r.json());
  });
  expect(output.map((p) => p.receiptNo).sort()).toEqual(
    inputs.map((_, i) => `M3/2026-27/${String(i + 1).padStart(4, "0")}`),
  );
  const one = recordedSchema.parse((await second.call("POST", "payments", cash(other.id))).json());
  expect(one.receiptNo).toBe("M3/2026-27/0001");
  expect((await race.call("GET", `${history(e.id)}?cursor=${one.paymentId}`)).statusCode).toBe(404);
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const page = paymentPageSchema.parse(
      (
        await race.call("GET", `${history(e.id)}?limit=7${cursor ? `&cursor=${cursor}` : ""}`)
      ).json(),
    );
    for (const p of page.items) {
      expect(seen.has(p.id)).toBe(false);
      seen.add(p.id);
    }
    cursor = page.nextCursor;
  } while (cursor);
  expect(seen.size).toBe(20);
  const schoolId = race.schoolId;
  await expect(
    withSchool(schoolId, async (tx) => {
      const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
      await recordPayment(tx, cash(e.id), { schoolId, actorId: owner.id, at: now() }, "payment");
      throw Error("late rollback");
    }),
  ).rejects.toThrow("late rollback");
  await withSchool(schoolId, async (tx) => {
    for (const count of [
      await tx.payment.count(),
      await tx.receiptFile.count(),
      await tx.message.count({ where: { relatedType: "m7_payment" } }),
      await tx.auditLog.count({ where: { entity: "payment", action: "create" } }),
    ])
      expect(count).toBe(20);
  });
  expect((await race.call("POST", "payments", cash(e.id))).json().receiptNo).toBe(
    "M3/2026-27/0021",
  );
});
it("uses the financial year of paidOn and continues after prefix edits", async () => {
  const e = await setup(dates);
  const enter = async (paidOn: string) =>
    (await dates.call("POST", "payments", { ...cash(e.id), paidOn })).json().receiptNo;
  expect(await enter("2026-03-31")).toBe("M3/2025-26/0001");
  expect(await enter("2026-04-01")).toBe("M3/2026-27/0001");
  expect((await dates.call("PATCH", "settings", { receiptPrefix: "TMS" })).statusCode).toBe(200);
  expect(await enter("2026-04-02")).toBe("TMS/2026-27/0002");
});
it("rejects payment above balance even across concurrent owners", async () => {
  const e = await setup(limited);
  const enter = (v: object) => limited.call("POST", "payments", { ...cash(e.id), ...v });
  for (const v of [
    { amountPaise: 0 },
    { amountPaise: -1 },
    { amountPaise: 1.5 },
    { amountPaise: 2147483648 },
    { paidOn: "2027-01-05" },
    { paidOn: "2026-02-29" },
    { mode: "card" },
    { upiRef: "X" },
  ])
    expect((await enter(v)).statusCode).toBe(400);
  const result = await Promise.all([enter({ amountPaise: 60000 }), enter({ amountPaise: 60000 })]);
  expect(result.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  expect(result.find((r) => r.statusCode === 409)?.json().error.code).toBe(
    "PAYMENT_EXCEEDS_BALANCE",
  );
  expect((await enter({ amountPaise: 40000 })).json().receiptNo).toBe("M3/2026-27/0002");
  expect((await limited.call("GET", history(e.id))).json().balancePaise).toBe(0);
});
it("replays a committed payment exactly once and isolates all owner payment operations", async () => {
  const e = await setup(exact);
  const input = { ...cash(e.id, 100000), mode: "upi", upiRef: " ref ", note: " first " };
  const submit = () => exact.call("POST", "payments", input);
  const [first, repeat] = await Promise.all([submit(), submit()]);
  expect([first.statusCode, repeat.statusCode].sort()).toEqual([200, 201]);
  expect(first.json()).toEqual(repeat.json());
  const p = recordedSchema.parse(first.json());
  const path = `payments/${p.paymentId}/void`,
    reason = { reason: "Wrong amount" };
  expect((await b.call("POST", "payments", input)).statusCode).toBe(404);
  expect((await b.call("GET", history(e.id))).statusCode).toBe(404);
  expect((await b.call("POST", path, reason)).statusCode).toBe(404);
  for (const change of [
    { amountPaise: 1 },
    { paidOn: "2027-01-01" },
    { note: "changed" },
    { upiRef: "other" },
    { enrollmentId: randomUUID() },
  ]) {
    expect((await exact.call("POST", "payments", { ...input, ...change })).json().error.code).toBe(
      "REQUEST_CONFLICT",
    );
  }
  expect((await exact.call("POST", path, { reason: "  " })).statusCode).toBe(400);
  expect((await exact.call("DELETE", `students/${e.studentId}`)).json().outcome).toBe("archived");
  expect((await submit()).json()).toEqual(p);
  expect((await exact.call("POST", "payments", cash(e.id))).json().error.code).toBe(
    "ENROLLMENT_NOT_PAYABLE",
  );
  const undo = () => exact.call("POST", path, reason);
  const [one, two] = await Promise.all([undo(), undo()]);
  expect(one.statusCode).toBe(200);
  expect(one.json()).toEqual(two.json());
  expect((await exact.call("POST", path, { reason: "other" })).json().error.code).toBe(
    "PAYMENT_ALREADY_VOID",
  );
  expect((await submit()).json()).toEqual(p);
  const page = paymentPageSchema.parse((await exact.call("GET", history(e.id))).json());
  expect(page).toMatchObject({
    archived: true,
    balancePaise: 100000,
    paidPaise: 0,
    items: [
      {
        note: "first",
        upiRef: "ref",
        messageStatus: "skipped",
        status: "void",
        files: [
          { kind: "original", id: p.originalFileId },
          { kind: "void", id: one.json().voidFileId },
        ],
      },
    ],
  });
  await withSchool(exact.schoolId, async (tx) => {
    expect(await tx.auditLog.count({ where: { entity: "payment", action: "void" } })).toBe(1);
    expect(await tx.message.count()).toBe(1);
    expect((await tx.receiptCounter.findFirstOrThrow()).lastNo).toBe(1);
  });
});

const legacy = fixture();
it("preserves a ready legacy original without inventing figures for a VOID copy", async () => {
  const { schoolId, call } = legacy;
  const e = await setup(legacy);
  const original = await withSchool(schoolId, async (tx) => {
    const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
    const fy = "2026-27";
    const receiptNo = receiptNumber("M3", fy, await takeReceiptNumber(tx, schoolId, fy));
    const payment = await tx.payment.create({
      data: {
        ...cash(e.id),
        paidOn: new Date("2027-01-04"),
        recordedBy: owner.id,
        schoolId,
        receiptNo,
      },
    });
    await tx.auditLog.create({
      data: {
        schoolId,
        actorId: owner.id,
        entity: "payment",
        entityId: payment.id,
        action: "create",
        at: now(),
      },
    });
    return tx.receiptFile.create({
      data: {
        schoolId,
        paymentId: payment.id,
        kind: "original",
        renderStatus: "ready",
        pdfKey: storage.receiptKey(schoolId, receiptNo, "original"),
        sha256: "a".repeat(64),
      },
    });
  });
  const read = async () => paymentPageSchema.parse((await call("GET", history(e.id))).json());
  expect((await read()).items[0]?.files).toMatchObject([
    { kind: "original", renderStatus: "ready", missingInputs: true },
  ]);
  const response = await call("POST", `payments/${original.paymentId}/void`, {
    reason: "Correction",
  });
  expect(response.statusCode).toBe(200);
  const voidId = response.json().voidFileId;
  expect((await read()).items[0]?.files).toMatchObject([
    { id: original.id, renderStatus: "ready" },
    { id: voidId, kind: "void", missingInputs: true },
  ]);
  expect((await call("GET", `receipt-files/${voidId}/download`)).json().error.code).toBe(
    "RECEIPT_RENDER_FAILED",
  );
  expect(
    await withSchool(schoolId, (tx) => tx.receiptFile.findUnique({ where: { id: original.id } })),
  ).toEqual(original);
});

const home = fixture(),
  empty = fixture();
it("totals valid collections and outstanding fees by payment date without multiplying enrollments", async () => {
  const { schoolId, call } = home;
  const totals = async () => (await call("GET", "collections")).json();
  const zero = { today: "2027-01-04", todayPaise: 0, monthPaise: 0, outstandingPaise: 0 };
  expect(await totals()).toEqual(zero);
  const e = await setup(home);
  const second = await withSchool(schoolId, async (tx) => {
    const row = await makeEnrollment(tx, {
      schoolId,
      courseId: e.courseId,
      trainerId: e.trainerId,
      studentId: e.studentId,
    });
    return tx.enrollment.update({
      where: { id: row.id },
      data: { status: "completed", feePaise: 2147483647, discountPaise: 5000 },
    });
  });
  expect((await totals()).outstandingPaise).toBe(2147578647);
  const enter = async (id: string, paidOn: string, amount: number) =>
    recordedSchema.parse((await call("POST", "payments", { ...cash(id, amount), paidOn })).json());
  await enter(e.id, "2026-12-31", 1000);
  const yesterday = await enter(e.id, "2027-01-03", 2000);
  await enter(e.id, "2027-01-04", 50000);
  await enter(second.id, "2027-01-04", 2147470000);
  expect(await totals()).toEqual({
    ...zero,
    todayPaise: 2147520000,
    monthPaise: 2147522000,
    outstandingPaise: 55647,
  });
  expect((await empty.call("GET", "collections")).json()).toEqual(zero);
  expect((await call("DELETE", `students/${e.studentId}`)).statusCode).toBe(200);
  expect(await totals()).toEqual({ ...zero, todayPaise: 2147520000, monthPaise: 2147522000 });
  await call("POST", `payments/${yesterday.paymentId}/void`, { reason: "Duplicate" });
  expect(await totals()).toEqual({ ...zero, todayPaise: 2147520000, monthPaise: 2147520000 });
});

const downloads = fixture(),
  outbox = fixture();
it("only downloads a verified ready file in scope, even after expiry", async () => {
  const { call, schoolId } = downloads;
  const e = await setup(downloads);
  const { originalFileId: id, receiptNo } = recordedSchema.parse(
    (await call("POST", "payments", cash(e.id))).json(),
  );
  const path = `receipt-files/${id}/download`;
  expect((await call("GET", path)).json().error.code).toBe("RECEIPT_NOT_READY");
  expect((await b.call("GET", path)).statusCode).toBe(404);
  const root = await mkdtemp(join(tmpdir(), "m5-private-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  try {
    const key = storage.receiptKey(schoolId, receiptNo, "original");
    const bytes = Buffer.from("%PDF-test");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const store = storage.receiptStore(schoolId);
    await store.putIfAbsent(key, bytes, { sha256, inputSha256: "a".repeat(64), receiptFileId: id });
    await withSchool(schoolId, (tx) =>
      tx.receiptFile.update({
        where: { id },
        data: { pdfKey: key, sha256, renderStatus: "ready" },
      }),
    );
    for (const planStatus of ["expired", "suspended"] as const) {
      await withSchool(schoolId, (tx) =>
        tx.school.update({ where: { id: schoolId }, data: { planStatus } }),
      );
      const response = await call("GET", path);
      expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(response.json()).toEqual({
        filename: "M3-2026-27-0001.pdf",
        kind: "local",
        base64: bytes.toString("base64"),
      });
      expect((await call("GET", history(e.id))).json().readOnly).toBe(true);
      expect((await call("POST", "payments", cash(e.id))).statusCode).toBe(403);
    }
    const signGet = vi.fn(async () => "https://example.test/private");
    const versionId = "verified-version";
    const mock = vi
      .spyOn(storage, "receiptStore")
      .mockReturnValueOnce({ ...store, signGet })
      .mockReturnValue({
        ...store,
        read: async (key) => ({ ...(await store.read(key)), versionId }),
        signGet,
      });
    try {
      expect((await call("GET", path)).statusCode).toBe(503);
      expect(signGet).not.toHaveBeenCalled();
      expect((await call("GET", path)).json()).toEqual({
        kind: "s3",
        filename: "M3-2026-27-0001.pdf",
        url: "https://example.test/private",
        expiresAt: new Date(+now() + 3600000).toISOString(),
      });
      expect(signGet).toHaveBeenCalledWith(key, 3600, versionId);
    } finally {
      mock.mockRestore();
    }
    await writeFile(join(root, key, "receipt.pdf"), "%PDF-changed");
    expect((await call("GET", path)).statusCode).toBe(503);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
it("publishes only committed file IDs and leaves failed enqueue work pending", async () => {
  const { schoolId } = outbox;
  const e = await setup(outbox),
    input = cash(e.id);
  const run = (rollback: boolean) =>
    withSchool(schoolId, (tx) =>
      collectJobs(tx, async (tx) => {
        const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
        const result = await recordPayment(
          tx,
          input,
          { schoolId, actorId: owner.id, at: now() },
          "payment",
        );
        if (rollback) throw Error("rolled back");
        return result;
      }),
    );
  const publish = vi.fn(async () => {
    throw Error("Redis unavailable");
  });
  const log = outbox.app.monitor;
  await expect(afterCommit(() => run(true), publish, log)).rejects.toThrow("rolled back");
  expect(publish).not.toHaveBeenCalled();
  const warn = vi.spyOn(log, "warn");
  try {
    const { result } = await afterCommit(() => run(false), publish, log);
    await afterCommit(() => run(false), publish, log);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls).toEqual([[{ schoolId, receiptFileId: result.originalFileId }]]);
    expect(await withSchool(schoolId, (tx) => tx.receiptFile.findMany())).toMatchObject([
      { renderStatus: "pending" },
    ]);
  } finally {
    warn.mockRestore();
  }
});

const cutoff = fixture();
it("switches financial years and Home at the exact Kolkata midnight on 1 April 2027", async () => {
  const { schoolId, app, call } = cutoff;
  const e = await setup(cutoff);
  const before = now().toISOString();
  try {
    setTestNow("2027-03-31T18:29:59Z");
    const token = await withSchool(schoolId, async (tx) => {
      const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
      return (await startSession(tx, app.authCrypto, owner, "android")).accessToken;
    });
    const post = (paidOn: string) => call("POST", "payments", { ...cash(e.id), paidOn }, token);
    const home = async () => (await call("GET", "collections", undefined, token)).json();
    expect((await post("2027-04-01")).statusCode).toBe(400);
    expect((await post("2027-03-31")).json().receiptNo).toBe("M3/2026-27/0001");
    expect(await home()).toMatchObject({ today: "2027-03-31", todayPaise: 1000, monthPaise: 1000 });
    setTestNow("2027-03-31T18:30:00Z");
    expect(await home()).toMatchObject({ today: "2027-04-01", todayPaise: 0, monthPaise: 0 });
    expect((await post("2027-04-01")).json().receiptNo).toBe("M3/2027-28/0001");
    expect((await post("2027-03-31")).json().receiptNo).toBe("M3/2026-27/0002");
    expect(await home()).toMatchObject({
      todayPaise: 1000,
      monthPaise: 1000,
      outstandingPaise: 97000,
    });
  } finally {
    setTestNow(before);
  }
});
