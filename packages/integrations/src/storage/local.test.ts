import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createLocalLogoStore, createLocalReceiptStore } from "./local.js";
import { ReceiptNotFound, receiptFilename, receiptKey } from "./types.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "private-store-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const schoolId = randomUUID(),
  logoKey = `schools/${schoolId}/logos/${randomUUID()}.png`,
  number = "TMS/2026-27/0001",
  key = receiptKey(schoolId, number, "original"),
  data = Buffer.from("%PDF-1.7\nTest\n%%EOF\n");
function metadata(pdf = data) {
  return {
    receiptFileId: randomUUID(),
    inputSha256: "a".repeat(64),
    sha256: createHash("sha256").update(pdf).digest("hex"),
  };
}

it("confines private logos and refuses overwrites", async () => {
  const store = createLocalLogoStore(root, schoolId);
  const bytes = Buffer.from("test");
  await store.put(logoKey, bytes);
  await expect(store.put(logoKey, bytes)).rejects.toThrow();
  await expect(store.get("../secret")).rejects.toThrow();
  await expect(store.remove(key)).rejects.toThrow();
  await expect(createLocalLogoStore(root, randomUUID()).get(logoKey)).rejects.toThrow();
  expect(await store.get(logoKey)).toEqual(bytes);
  await store.remove(logoKey);
  await expect(store.get(logoKey)).rejects.toThrow();
});

it("rejects wrong schools, invalid receipt paths and year mismatches", async () => {
  const store = createLocalReceiptStore(root, schoolId);
  expect(key).toBe(`schools/${schoolId}/receipts/2026-27/${number}.pdf`);
  expect(receiptFilename(key)).toBe("TMS-2026-27-0001.pdf");
  expect(receiptFilename(receiptKey(schoolId, "A-2/2099-00/10000", "void"))).toBe(
    "A-2-2099-00-10000-void.pdf",
  );
  for (const bad of [
    key.replace(schoolId, randomUUID()),
    key.replace("TMS", "../a"),
    key.replace("TMS", ".."),
    key.replace("0001", "0000"),
    key.replace("0001", "00001"),
    key.replace("0001", "1"),
    key.replace("2026-27", "2025-26"),
    key.replaceAll("2026-27", "2026-50"),
    key.replace("TMS", "x\\y"),
    key.replace("TMS", "%2f"),
    key.replace(".pdf", ".txt"),
    logoKey,
    `${key}\n`,
    `${key}/receipt.pdf`,
  ]) {
    await expect(store.putIfAbsent(bad, data, metadata())).rejects.toThrow();
    await expect(store.read(bad)).rejects.toThrow();
  }
  expect(await readdir(root)).toEqual([]);
});

it("publishes one complete private receipt with its exact metadata across concurrent writes", async () => {
  const store = createLocalReceiptStore(root, schoolId);
  await expect(store.read(key)).rejects.toBeInstanceOf(ReceiptNotFound);
  const entries = Array.from({ length: 12 }, (_, n) => {
    const bytes = Buffer.from(`%PDF-1.7\n${n}\n%%EOF\n`);
    return { bytes, metadata: metadata(bytes) };
  });
  const results = await Promise.all(
    entries.map(({ bytes, metadata }) => store.putIfAbsent(key, bytes, metadata)),
  );
  expect(results.filter((value) => value === "stored")).toHaveLength(1);
  expect(results.filter((value) => value === "exists")).toHaveLength(11);
  const original = entries[results.indexOf("stored")];
  expect(await store.read(key)).toEqual(original);
  expect(await readdir(join(root, key, ".."))).toEqual(["0001.pdf"]);
  for (const file of ["metadata.json", "receipt.pdf"])
    expect((await stat(join(root, key, file))).mode & 0o777).toBe(0o600);
  expect((await stat(join(root, key))).mode & 0o777).toBe(0o700);
  const reversal = receiptKey(schoolId, number, "void");
  expect(await store.putIfAbsent(reversal, data, metadata())).toBe("stored");
  expect(await store.read(key)).toEqual(original);
});

it("rejects bad metadata and leaves damaged objects untouched", async () => {
  const store = createLocalReceiptStore(root, schoolId);
  await expect(
    store.putIfAbsent(key, data, { ...metadata(), sha256: "b".repeat(64) }),
  ).rejects.toThrow();
  await expect(
    store.putIfAbsent(key, data, { ...metadata(), inputSha256: "invalid" }),
  ).rejects.toThrow();
  await store.putIfAbsent(key, data, metadata());
  await writeFile(join(root, key, "receipt.pdf"), "%PDF-altered");
  await expect(store.read(key)).rejects.toThrow("Invalid receipt content");
  expect(await store.putIfAbsent(key, data, metadata())).toBe("exists");
  await expect(store.read(key)).rejects.toThrow("Invalid receipt content");
  await rm(join(root, key, "metadata.json"));
  await expect(store.read(key)).rejects.not.toBeInstanceOf(ReceiptNotFound);
});

it("refuses symlinked directories, receipt bodies and logos", async () => {
  const store = createLocalReceiptStore(root, schoolId),
    logos = createLocalLogoStore(root, schoolId);
  const hidden = join(root, "hidden");
  await mkdir(hidden);
  await symlink(hidden, join(root, "schools"));
  await expect(store.putIfAbsent(key, data, metadata())).rejects.toThrow("Unsafe");
  await expect(store.read(key)).rejects.toThrow("Unsafe");
  await expect(logos.put(logoKey, data)).rejects.toThrow("Unsafe");
  expect(await readdir(hidden)).toEqual([]);
  await rm(join(root, "schools"));
  await store.putIfAbsent(key, data, metadata());
  const file = join(root, key, "receipt.pdf");
  await rm(file);
  const other = join(hidden, "file");
  await writeFile(other, data);
  await symlink(other, file);
  await expect(store.read(key)).rejects.toThrow();
  await mkdir(join(root, logoKey, ".."));
  await symlink(other, join(root, logoKey));
  await expect(logos.get(logoKey)).rejects.toThrow();
  await expect(logos.remove(logoKey)).rejects.toThrow();
});
