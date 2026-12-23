import { createHash, randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createS3Stores, type S3Adapter } from "./s3.js";
import { maxReceiptBytes, ReceiptNotFound, receiptKey } from "./types.js";

const schoolId = randomUUID(),
  key = receiptKey(schoolId, "M5/2026-27/0001", "void");
const logo = `schools/${schoolId}/logos/${randomUUID()}.png`;
const data = Buffer.from("%PDF-1.7\nTest\n%%EOF\n");
const metadata = {
  receiptFileId: randomUUID(),
  inputSha256: "b".repeat(64),
  sha256: createHash("sha256").update(data).digest("hex"),
};
const object = {
  VersionId: "verified-version",
  ContentLength: data.length,
  Body: { transformToByteArray: async () => data },
  Metadata: {
    receiptfileid: metadata.receiptFileId,
    inputsha256: metadata.inputSha256,
    sha256: metadata.sha256,
  },
};
const bucket = "private-test";
const disposition = 'attachment; filename="M5-2026-27-0001-void.pdf"';
function fixture() {
  const sdk = {
    put: vi.fn<S3Adapter["put"]>().mockResolvedValue({}),
    get: vi.fn<S3Adapter["get"]>().mockResolvedValue(object),
    remove: vi.fn<S3Adapter["remove"]>().mockResolvedValue({}),
    versioning: vi.fn<S3Adapter["versioning"]>().mockResolvedValue({ Status: "Enabled" }),
    sign: vi.fn<S3Adapter["sign"]>().mockResolvedValue("https://example.test/attachment"),
  };
  return { sdk, ...createS3Stores(schoolId, bucket, sdk) };
}

it("requires S3 versioning and publishes encrypted private objects conditionally", async () => {
  const { sdk, receipts } = fixture();
  sdk.versioning.mockResolvedValueOnce({ Status: "Suspended" });
  await expect(receipts.putIfAbsent(key, data, metadata)).rejects.toThrow("versioning");
  expect(sdk.put).not.toHaveBeenCalled();
  expect(await receipts.putIfAbsent(key, data, metadata)).toBe("stored");
  expect(sdk.versioning.mock.calls[0]?.[0].input).toEqual({ Bucket: bucket });
  expect(sdk.put.mock.calls[0]?.[0].input).toEqual({
    Bucket: bucket,
    Key: key,
    Body: data,
    ServerSideEncryption: "AES256",
    IfNoneMatch: "*",
    ContentType: "application/pdf",
    CacheControl: "private, no-store",
    ContentDisposition: disposition,
    Metadata: object.Metadata,
  });
  sdk.put.mockRejectedValueOnce(Object.assign(new Error(), { name: "PreconditionFailed" }));
  expect(await receipts.putIfAbsent(key, data, metadata)).toBe("exists");
  sdk.put.mockRejectedValueOnce(new Error("Unavailable"));
  await expect(receipts.putIfAbsent(key, data, metadata)).rejects.toThrow("Unavailable");
  expect(sdk.remove).not.toHaveBeenCalled();
});

it("checks object size, metadata and digest on S3 reads", async () => {
  const { sdk, receipts } = fixture();
  expect(await receipts.read(key)).toEqual({ bytes: data, metadata, versionId: object.VersionId });
  expect(sdk.get.mock.calls[0]?.[0].input).toEqual({ Bucket: bucket, Key: key });
  sdk.get.mockRejectedValueOnce(Object.assign(new Error(), { name: "NoSuchKey" }));
  await expect(receipts.read(key)).rejects.toBeInstanceOf(ReceiptNotFound);
  sdk.get.mockRejectedValueOnce(new Error("Access denied"));
  await expect(receipts.read(key)).rejects.toThrow("Access denied");
  for (const invalid of [
    { VersionId: undefined },
    { VersionId: "null" },
    { ContentLength: maxReceiptBytes + 1 },
    { ContentLength: data.length + 1 },
    { Metadata: {} },
    { Metadata: { ...object.Metadata, sha256: "0".repeat(64) } },
  ]) {
    sdk.get.mockResolvedValueOnce({ ...object, ...invalid });
    await expect(receipts.read(key)).rejects.toThrow();
  }
});

it("issues one-hour HTTPS attachment links for scoped receipt keys only", async () => {
  const { sdk, receipts } = fixture();
  const other = key.replace(schoolId, randomUUID());
  await expect(receipts.signGet(other, 3600, object.VersionId)).rejects.toThrow();
  await expect(receipts.read(other)).rejects.toThrow();
  await expect(receipts.putIfAbsent(other, data, metadata)).rejects.toThrow();
  await expect(receipts.signGet(logo, 3600, object.VersionId)).rejects.toThrow();
  await expect(receipts.signGet(key, 3600, "null")).rejects.toThrow();
  expect(sdk.sign).not.toHaveBeenCalled();
  expect(sdk.get).not.toHaveBeenCalled();
  expect(sdk.versioning).not.toHaveBeenCalled();
  const { versionId } = await receipts.read(key);
  if (!versionId) throw Error("Missing object version");
  sdk.get.mockResolvedValue({ ...object, VersionId: "replaced-version" });
  expect(await receipts.signGet(key, 3600, versionId)).toBe("https://example.test/attachment");
  expect(sdk.sign.mock.calls[0]?.[0].input).toEqual({
    Bucket: bucket,
    Key: key,
    VersionId: object.VersionId,
    ResponseContentDisposition: disposition,
    ResponseCacheControl: "private, no-store",
  });
  expect(sdk.sign.mock.calls[0]?.[1]).toEqual({ expiresIn: 3600 });
  sdk.sign.mockResolvedValueOnce("http://example.test/insecure");
  await expect(receipts.signGet(key, 3600, versionId)).rejects.toThrow();
});

it("keeps S3 logo operations separate from receipts and other schools", async () => {
  const { sdk, logos } = fixture();
  for (const bad of [key, logo.replace(schoolId, randomUUID()), "../secret"]) {
    await expect(logos.get(bad)).rejects.toThrow();
    await expect(logos.put(bad, data)).rejects.toThrow();
    await expect(logos.remove(bad)).rejects.toThrow();
  }
  expect(sdk.remove).not.toHaveBeenCalled();
  await logos.put(logo, data);
  expect(sdk.put.mock.calls[0]?.[0].input).toEqual({
    Bucket: bucket,
    Key: logo,
    Body: data,
    IfNoneMatch: "*",
    ServerSideEncryption: "AES256",
    ContentType: "image/png",
    CacheControl: "private, no-store",
  });
  expect(await logos.get(logo)).toEqual(data);
  await logos.remove(logo);
  expect(sdk.remove.mock.calls[0]?.[0].input).toEqual({ Bucket: bucket, Key: logo });
});
