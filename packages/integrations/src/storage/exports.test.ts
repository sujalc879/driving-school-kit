import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExportMetadata } from "@ds/shared/contract";
import { expect, it, vi } from "vitest";
import { createLocalExportStore, createLocalLogoStore, createLocalReceiptStore } from "./local.js";
import { createS3Stores, type S3Adapter } from "./s3.js";
import {
  ExportNotFound,
  exportFilename,
  exportKey,
  exportMime,
  maxExportBytes,
  receiptKey,
} from "./types.js";

const schoolId = randomUUID(),
  exportId = randomUUID();
const key = exportKey(schoolId, exportId, "xlsx");
const bytes = Buffer.from("PK\x03\x04spreadsheet");
const pdf = Buffer.from("%PDF-print");
const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const metadata: ExportMetadata = {
  exportId,
  view: "monthly",
  period: "2026-04",
  format: "xlsx",
  asOf: "2026-04-03T08:35:00.000Z",
  publishedAt: "2026-04-03T08:35:01.000Z",
  sha256: digest(bytes),
};
const logo = `schools/${schoolId}/logos/${randomUUID()}.png`;
const original = receiptKey(schoolId, "DEMO/2026-27/0001", "original");
const reversal = receiptKey(schoolId, "DEMO/2026-27/0001", "void");
const invalidKeys = [
  original,
  reversal,
  logo,
  key.replace(schoolId, randomUUID()),
  key.replace(exportId, "../test"),
  key.replace("xlsx", "txt"),
  `${key}\n`,
];

it("expires and removes only the intended export", async ({ onTestFinished }) => {
  const dir = await mkdtemp(join(tmpdir(), "reports-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const store = createLocalExportStore(dir, schoolId);
  const logos = createLocalLogoStore(dir, schoolId);
  const receipts = createLocalReceiptStore(dir, schoolId);
  await logos.put(logo, bytes);
  for (const path of [original, reversal]) {
    await receipts.putIfAbsent(path, pdf, {
      receiptFileId: randomUUID(),
      sha256: digest(pdf),
      inputSha256: "0".repeat(64),
    });
  }
  const other = exportKey(schoolId, exportId, "pdf");
  await store.putIfAbsent(other, pdf, { ...metadata, format: "pdf", sha256: digest(pdf) });
  const outcomes = await Promise.all(
    Array.from({ length: 6 }, () => store.putIfAbsent(key, bytes, metadata)),
  );
  expect(outcomes.filter((x) => x === "stored")).toHaveLength(1);
  expect(await store.read(key)).toEqual({ bytes, metadata });
  expect((await stat(join(dir, key, "report"))).mode & 0o777).toBe(0o600);
  for (const bad of invalidKeys) {
    await expect(store.read(bad)).rejects.toThrow();
    await expect(store.putIfAbsent(bad, bytes, metadata)).rejects.toThrow();
    await expect(store.remove(bad)).rejects.toThrow();
  }
  await store.remove(key);
  await store.remove(key);
  await expect(store.read(key)).rejects.toBeInstanceOf(ExportNotFound);
  expect((await store.read(other)).bytes).toEqual(pdf);
  expect(await logos.get(logo)).toEqual(bytes);
  for (const path of [original, reversal]) expect((await receipts.read(path)).bytes).toEqual(pdf);
});

it("finishes an interrupted export deletion without affecting receipts", async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "reports-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const store = createLocalExportStore(dir, schoolId);
  await store.putIfAbsent(key, bytes, metadata);
  const target = join(dir, key);
  const deleting = `${target}.deleting`;
  await rename(target, deleting);
  await rm(join(deleting, "metadata.json"));
  await expect(store.read(key)).rejects.toBeInstanceOf(ExportNotFound);
  await store.remove(key);
  await expect(stat(deleting)).rejects.toMatchObject({ code: "ENOENT" });
  await store.remove(key);
});

it("refuses unsafe local paths, links, invalid content and mismatched export metadata", async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "reports-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const store = createLocalExportStore(dir, schoolId);
  const huge = Buffer.alloc(maxExportBytes + 1);
  bytes.copy(huge);
  await expect(
    store.putIfAbsent(key, huge, { ...metadata, sha256: digest(huge) }),
  ).rejects.toThrow();
  const hidden = join(dir, "hidden");
  await mkdir(hidden);
  const link = join(dir, "schools");
  await symlink(hidden, link);
  await expect(store.read(key)).rejects.toThrow();
  await expect(store.putIfAbsent(key, bytes, metadata)).rejects.toThrow();
  await expect(store.remove(key)).rejects.toThrow();
  await rm(link);
  for (const bad of [
    { sha256: "0".repeat(64) },
    { exportId: randomUUID() },
    { period: "2026-13" },
    { format: "pdf" as const },
  ]) {
    await expect(store.putIfAbsent(key, bytes, { ...metadata, ...bad })).rejects.toThrow();
  }
  await expect(store.putIfAbsent(key, pdf, { ...metadata, sha256: digest(pdf) })).rejects.toThrow();
  await store.putIfAbsent(key, bytes, metadata);
  const file = join(dir, key, "report");
  await writeFile(file, Buffer.concat([bytes, bytes]));
  await expect(store.read(key)).rejects.toThrow();
  await rm(file);
  const target = join(hidden, "file");
  await writeFile(target, bytes);
  await symlink(target, file);
  await expect(store.read(key)).rejects.toThrow();
  await expect(store.remove(key)).rejects.toThrow();
});

it("publishes private exports and signs or removes the inspected object version only", async () => {
  const VersionId = "version-1";
  const object = {
    VersionId,
    ContentLength: bytes.length,
    Body: { transformToByteArray: async () => bytes },
    Metadata: { schoolid: schoolId, report: JSON.stringify(metadata) },
  };
  const sdk = {
    put: vi.fn<S3Adapter["put"]>().mockResolvedValue({}),
    get: vi.fn<S3Adapter["get"]>().mockResolvedValue(object),
    versioning: vi.fn<S3Adapter["versioning"]>().mockResolvedValue({ Status: "Enabled" }),
    remove: vi.fn<S3Adapter["remove"]>().mockResolvedValue({}),
    sign: vi.fn<S3Adapter["sign"]>().mockResolvedValue("https://example.test/attachment"),
  };
  const Bucket = "private";
  const store = createS3Stores(schoolId, Bucket, sdk).exports;
  for (const bad of invalidKeys) {
    await expect(store.read(bad)).rejects.toThrow();
    await expect(store.putIfAbsent(bad, bytes, metadata)).rejects.toThrow();
    await expect(store.signGet(bad, 3600, VersionId)).rejects.toThrow();
    await expect(store.remove(bad, VersionId)).rejects.toThrow();
  }
  expect(sdk.get).not.toHaveBeenCalled();
  expect(sdk.put).not.toHaveBeenCalled();
  sdk.versioning.mockResolvedValueOnce({ Status: "Suspended" });
  await expect(store.putIfAbsent(key, bytes, metadata)).rejects.toThrow("versioning");
  expect(await store.putIfAbsent(key, bytes, metadata)).toBe("stored");
  const disposition = `attachment; filename="${exportFilename(key, schoolId)}"`;
  expect(sdk.put.mock.calls[0]?.[0].input).toEqual({
    Bucket,
    Key: key,
    Body: bytes,
    IfNoneMatch: "*",
    ServerSideEncryption: "AES256",
    ContentType: exportMime.xlsx,
    ContentDisposition: disposition,
    CacheControl: "private, no-store",
    Metadata: { schoolid: schoolId, report: expect.any(String) },
  });
  expect(JSON.parse(sdk.put.mock.calls[0]?.[0].input.Metadata?.report ?? "null")).toEqual(metadata);
  sdk.put.mockRejectedValueOnce(Object.assign(new Error(), { name: "PreconditionFailed" }));
  expect(await store.putIfAbsent(key, bytes, metadata)).toBe("exists");
  sdk.get.mockRejectedValueOnce(Object.assign(new Error(), { name: "NoSuchKey" }));
  await expect(store.read(key)).rejects.toBeInstanceOf(ExportNotFound);
  for (const invalid of [
    { VersionId: "null" },
    { VersionId: undefined },
    { ContentLength: maxExportBytes + 1 },
    { ContentLength: 1 },
    { Metadata: { ...object.Metadata, schoolid: randomUUID() } },
    {
      Metadata: {
        ...object.Metadata,
        report: JSON.stringify({ ...metadata, sha256: "0".repeat(64) }),
      },
    },
  ]) {
    sdk.get.mockResolvedValueOnce({ ...object, ...invalid });
    await expect(store.read(key)).rejects.toThrow();
  }
  const file = await store.read(key);
  expect(file).toEqual({ versionId: VersionId, bytes, metadata });
  if (!file.versionId) throw Error();
  sdk.get.mockResolvedValue({ ...object, VersionId: "version-2" });
  for (const ttl of [0, 0.5, 3601])
    await expect(store.signGet(key, ttl, file.versionId)).rejects.toThrow();
  await expect(store.signGet(key, 60, "null")).rejects.toThrow();
  await expect(store.remove(key)).rejects.toThrow();
  await expect(store.remove(key, "null")).rejects.toThrow();
  expect(sdk.sign).not.toHaveBeenCalled();
  expect(sdk.remove).not.toHaveBeenCalled();
  const signingDate = new Date("2026-04-04T08:34:01.000Z");
  await store.signGet(key, 60, file.versionId, signingDate);
  expect(sdk.sign.mock.calls[0]?.[0].input).toEqual({
    Bucket,
    Key: key,
    VersionId,
    ResponseContentDisposition: disposition,
    ResponseCacheControl: "private, no-store",
  });
  expect(sdk.sign.mock.calls[0]?.[1]).toEqual({ expiresIn: 60, signingDate });
  await store.remove(key, file.versionId);
  expect(sdk.remove.mock.calls[0]?.[0].input).toEqual({ Bucket, Key: key, VersionId });
});
