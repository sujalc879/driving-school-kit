import { settingsSchema } from "@ds/shared/contract";
import { expect, it } from "vitest";
import { fixture } from "../fixtures.js";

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

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withSchool } from "@ds/db";
import * as storage from "@ds/integrations/storage";
import { vi } from "vitest";

it("publishes only valid private school logos", async () => {
  const root = await mkdtemp(join(tmpdir(), "m3-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  try {
    const path = "settings/logo";
    const png = {
      mimeType: "image/png",
      base64:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    };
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
    const store = storage.createLocalLogoStore(root);
    const previous = await withSchool(a.schoolId, (tx) =>
      tx.school.findUniqueOrThrow({ where: { id: a.schoolId }, select: { planStatus: true } }),
    );
    const spy = vi.spyOn(storage, "createLocalLogoStore").mockReturnValueOnce({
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
