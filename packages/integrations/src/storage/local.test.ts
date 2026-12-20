import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createLocalLogoStore } from "./local.js";

it("confines private files and refuses overwrites", async () => {
  const path = await mkdtemp(join(tmpdir(), "logo-"));
  try {
    const store = createLocalLogoStore(path),
      key = `schools/${randomUUID()}/logos/${randomUUID()}.png`;
    const bytes = Buffer.from("test");
    await store.put(key, bytes);
    await expect(store.put(key, bytes)).rejects.toThrow();
    await expect(store.get("../secret")).rejects.toThrow();
    expect(await store.get(key)).toEqual(bytes);
    await store.remove(key);
    await expect(store.get(key)).rejects.toThrow();
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
