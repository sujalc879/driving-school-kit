import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withSchool } from "@ds/db";
import * as storage from "@ds/integrations/storage";
import { admittedSchema, recordedSchema, settingsSchema } from "@ds/shared/contract";
import { expect, it, vi } from "vitest";
import { fixture, trainerPhone } from "../fixtures.js";

const png = {
  mimeType: "image/png",
  base64:
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
};

const a = fixture(),
  b = fixture();
it("reads only the signed-in owner's settings", async () => {
  for (const { schoolId, call } of [a, b]) {
    const res = await call("GET", "settings");
    expect(res.statusCode).toBe(200);
    expect(settingsSchema.parse(res.json())).toMatchObject({
      name: schoolId,
      workingDays: [1, 2, 3, 4, 5, 6],
      today: "2027-01-04",
    });
  }
});

it("publishes only valid private school logos", async () => {
  const root = await mkdtemp(join(tmpdir(), "m3-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  try {
    const path = "settings/logo";
    expect((await a.call("PUT", path, png)).statusCode).toBe(204);
    for (const bad of [
      { ...png, key: "../other" },
      { ...png, mimeType: "image/jpeg" },
      { ...png, base64: "A".repeat(700000) },
    ])
      expect((await a.call("PUT", path, bad)).statusCode).toBe(400);
    expect((await b.call("GET", path)).statusCode).toBe(404);
    expect((await b.call("DELETE", path)).statusCode).toBe(204);
    expect((await a.call("GET", path)).json()).toEqual(png);
    const dir = join(root, "schools", a.schoolId, "logos");
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    const store = storage.createLocalLogoStore(root, a.schoolId);
    const previous = await withSchool(a.schoolId, (tx) =>
      tx.school.findUniqueOrThrow({ where: { id: a.schoolId }, select: { planStatus: true } }),
    );
    const spy = vi.spyOn(storage, "logoStore").mockReturnValueOnce({
      ...store,
      async put(key, bytes) {
        await store.put(key, bytes);
        await withSchool(a.schoolId, (tx) =>
          tx.school.update({ where: { id: a.schoolId }, data: { planStatus: "expired" } }),
        );
      },
    });
    try {
      const failure = await a.call("PUT", path, png);
      expect(failure.statusCode).toBe(403);
      expect(failure.json().error.code).toBe("SCHOOL_READ_ONLY");
      expect(await readdir(dir)).toEqual(files);
      expect((await a.call("GET", path)).json()).toEqual(png);
    } finally {
      spy.mockRestore();
      await withSchool(a.schoolId, (tx) =>
        tx.school.update({ where: { id: a.schoolId }, data: previous }),
      );
    }
    expect((await a.call("DELETE", path)).statusCode).toBe(204);
    expect((await a.call("GET", path)).statusCode).toBe(404);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
it("keeps the M2 profile and new settings in sync", async () => {
  const data = { name: "City", address: "Test", phone: "9999980001", receiptPrefix: "ABC" };
  expect((await a.call("PATCH", "settings", data)).json()).toMatchObject({
    ...data,
    phone: "+919999980001",
  });
  expect((await a.call("GET", "school-profile")).json()).toEqual({ name: "City", readOnly: false });
  expect((await b.call("GET", "settings")).json().name).toBe(b.schoolId);
});

it("cleans a logo after a lost upload reply and never deletes a conflicting object", async () => {
  const root = await mkdtemp(join(tmpdir(), "m5-upload-"));
  const store = storage.createLocalLogoStore(root, b.schoolId);
  const remove = vi.fn(store.remove);
  const put = vi.fn(async (key: string, bytes: Uint8Array) => {
    await store.put(key, bytes);
    throw Error("Lost reply");
  });
  const spy = vi.spyOn(storage, "logoStore").mockReturnValue({ ...store, put, remove });
  try {
    const send = () => b.call("PUT", "settings/logo", png);
    expect((await send()).statusCode).toBe(503);
    expect(remove).toHaveBeenCalledWith(put.mock.calls[0]?.[0]);
    expect(await readdir(join(root, "schools", b.schoolId, "logos"))).toEqual([]);
    for (const conflict of [
      { code: "EEXIST" },
      { name: "PreconditionFailed" },
      { name: "ConditionalRequestConflict" },
      { $metadata: { httpStatusCode: 412 } },
    ]) {
      put.mockRejectedValueOnce(conflict);
      expect((await send()).statusCode).toBe(503);
    }
    expect(remove).toHaveBeenCalledTimes(1);
    expect((await b.call("GET", "settings")).json().hasLogo).toBe(false);
  } finally {
    spy.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

it("retains exactly the logo captured by a payment racing replacement", async () => {
  const root = await mkdtemp(join(tmpdir(), "m5-logos-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  try {
    const course = await a.call("POST", "courses", { name: "Standard", feePaise: 650000 });
    const trainer = await a.call("POST", "trainers", {
      name: "Suresh",
      phone: await trainerPhone(),
      temporaryPassword: randomUUID(),
    });
    const admitted = await a.call("POST", "admissions", {
      clientRequestId: randomUUID(),
      courseId: course.json().id,
      trainerId: trainer.json().id,
      student: { name: "Ravi", dob: "2000-01-04", phone: "9999980003", whatsappOptIn: false },
      startDate: "2027-01-04",
      slotStart: "07:00",
    });
    const { enrollmentId } = admittedSchema.parse(admitted.json());
    const path = "settings/logo";
    expect((await a.call("PUT", path, png)).statusCode).toBe(204);
    const [payment, replacement] = await Promise.all([
      a.call("POST", "payments", {
        clientRequestId: randomUUID(),
        enrollmentId,
        amountPaise: 200000,
        paidOn: "2027-01-04",
        mode: "cash",
      }),
      a.call("PUT", path, png),
    ]);
    expect(replacement.statusCode).toBe(204);
    const { originalFileId } = recordedSchema.parse(payment.json());
    expect((await a.call("DELETE", path)).statusCode).toBe(204);

    const { logoKey } = await withSchool(a.schoolId, (tx) =>
      tx.receiptFile.findUniqueOrThrow({
        where: { id: originalFileId },
        select: { logoKey: true },
      }),
    );
    if (!logoKey) throw new Error("Missing receipt logo");
    expect(await storage.logoStore(a.schoolId).get(logoKey)).toEqual(
      Buffer.from(png.base64, "base64"),
    );
    expect(await readdir(join(root, "schools", a.schoolId, "logos"))).toEqual([
      logoKey.split("/").at(-1),
    ]);
    await expect(storage.logoStore(b.schoolId).get(logoKey)).rejects.toThrow();
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
