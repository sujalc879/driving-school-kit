import {
  DeleteObjectCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { now } from "@ds/shared/time";
import { z } from "zod";
import {
  checkedExport,
  checkedReceipt,
  checkLogoKey,
  ExportNotFound,
  exportFilename,
  exportMime,
  type LogoStore,
  maxExportBytes,
  maxLogoBytes,
  maxReceiptBytes,
  ReceiptNotFound,
  receiptFilename,
  type S3Exports,
  type S3Receipts,
} from "./types.js";

type StoredObject = {
  ContentLength?: number;
  VersionId?: string;
  Body?: { transformToByteArray(): Promise<Uint8Array> };
  Metadata?: Record<string, string>;
};
// An unversioned or suspended bucket can return the mutable "null" version.
const objectVersion = z
  .string()
  .min(1)
  .max(1024)
  .refine((id) => id !== "null" && id.trim() === id);
export type S3Adapter = {
  get(command: GetObjectCommand): Promise<StoredObject>;
  put(command: PutObjectCommand): Promise<unknown>;
  remove(command: DeleteObjectCommand): Promise<unknown>;
  versioning(command: GetBucketVersioningCommand): Promise<{ Status?: string }>;
  sign(
    command: GetObjectCommand,
    options: { expiresIn: number; signingDate?: Date },
  ): Promise<string>;
};
export function awsStorage(region: string): S3Adapter {
  const client = new S3Client({ region });
  return {
    get: (command) => client.send(command),
    put: (command) => client.send(command),
    remove: (command) => client.send(command),
    versioning: (command) => client.send(command),
    sign: (command, options) => getSignedUrl(client, command, options),
  };
}

async function readBounded({ ContentLength, Body }: StoredObject, limit: number) {
  if (!Body || !ContentLength || ContentLength < 1 || ContentLength > limit) {
    if (Body && "destroy" in Body && typeof Body.destroy === "function") Body.destroy();
    throw new Error("Invalid storage object size");
  }
  const bytes = await Body.transformToByteArray();
  if (bytes.length !== ContentLength) throw new Error("Incomplete storage object");
  return bytes;
}

export function createS3Stores(schoolId: string, bucket: string, sdk: S3Adapter) {
  z.uuid().parse(schoolId);
  function logo(Key: string) {
    checkLogoKey(schoolId, Key);
    return { Bucket: bucket, Key };
  }
  function receipt(Key: string) {
    const filename = receiptFilename(Key, schoolId);
    return { Bucket: bucket, Key, filename };
  }
  const logos: LogoStore = {
    async put(key, bytes) {
      if (bytes.length > maxLogoBytes) throw new Error("Logo too large");
      await sdk.put(
        new PutObjectCommand({
          ...logo(key),
          Body: bytes,
          ServerSideEncryption: "AES256",
          IfNoneMatch: "*",
          ContentType: key.endsWith(".png") ? "image/png" : "image/jpeg",
          CacheControl: "private, no-store",
        }),
      );
    },
    async get(key) {
      return readBounded(await sdk.get(new GetObjectCommand(logo(key))), maxLogoBytes);
    },
    async remove(key) {
      await sdk.remove(new DeleteObjectCommand(logo(key)));
    },
  };
  const receipts: S3Receipts = {
    async putIfAbsent(key, bytes, input) {
      const { Bucket, Key, filename } = receipt(key);
      const { metadata } = checkedReceipt(bytes, input);
      const versioning = await sdk.versioning(new GetBucketVersioningCommand({ Bucket }));
      if (versioning.Status !== "Enabled") throw new Error("Receipt storage requires versioning");
      try {
        await sdk.put(
          new PutObjectCommand({
            Bucket,
            Key,
            Body: bytes,
            ServerSideEncryption: "AES256",
            IfNoneMatch: "*",
            ContentType: "application/pdf",
            CacheControl: "private, no-store",
            ContentDisposition: `attachment; filename="${filename}"`,
            Metadata: {
              receiptfileid: metadata.receiptFileId,
              inputsha256: metadata.inputSha256,
              sha256: metadata.sha256,
            },
          }),
        );
        return "stored";
      } catch (error) {
        if (error instanceof Error && error.name === "PreconditionFailed") return "exists";
        throw error;
      }
    },
    async read(key) {
      const { Bucket, Key } = receipt(key);
      const result = await sdk.get(new GetObjectCommand({ Bucket, Key })).catch((error) => {
        if (error instanceof Error && error.name === "NoSuchKey") throw new ReceiptNotFound();
        throw error;
      });
      const metadata = result.Metadata;
      const verified = checkedReceipt(await readBounded(result, maxReceiptBytes), {
        receiptFileId: metadata?.receiptfileid,
        inputSha256: metadata?.inputsha256,
        sha256: metadata?.sha256,
      });
      return { ...verified, versionId: objectVersion.parse(result.VersionId) };
    },
    async signGet(key, seconds, versionId) {
      const { Bucket, Key, filename } = receipt(key);
      if (seconds !== 3600) throw new Error("Invalid receipt link lifetime");
      const url = await sdk.sign(
        new GetObjectCommand({
          Bucket,
          Key,
          VersionId: objectVersion.parse(versionId),
          ResponseContentDisposition: `attachment; filename="${filename}"`,
          ResponseCacheControl: "private, no-store",
        }),
        { expiresIn: seconds },
      );
      return z.url({ protocol: /^https$/ }).parse(url);
    },
  };
  const exports: S3Exports = {
    async putIfAbsent(Key, bytes, input) {
      const filename = exportFilename(Key, schoolId);
      const { metadata } = checkedExport(Key, schoolId, bytes, input);
      const Bucket = bucket;
      const versioning = await sdk.versioning(new GetBucketVersioningCommand({ Bucket }));
      if (versioning.Status !== "Enabled") throw new Error("Export storage requires versioning");
      try {
        await sdk.put(
          new PutObjectCommand({
            Bucket,
            Key,
            Body: bytes,
            ServerSideEncryption: "AES256",
            IfNoneMatch: "*",
            ContentType: exportMime[metadata.format],
            CacheControl: "private, no-store",
            ContentDisposition: `attachment; filename="${filename}"`,
            Metadata: { schoolid: schoolId, report: JSON.stringify(metadata) },
          }),
        );
        return "stored";
      } catch (error) {
        if (error instanceof Error && error.name === "PreconditionFailed") return "exists";
        throw error;
      }
    },
    async read(Key) {
      exportFilename(Key, schoolId);
      const object = await sdk.get(new GetObjectCommand({ Bucket: bucket, Key })).catch((error) => {
        if (error instanceof Error && error.name === "NoSuchKey") throw new ExportNotFound();
        throw error;
      });
      const bytes = await readBounded(object, maxExportBytes);
      if (object.Metadata?.schoolid !== schoolId || !object.Metadata.report)
        throw new Error("Missing export metadata");
      const file = checkedExport(Key, schoolId, bytes, JSON.parse(object.Metadata.report));
      return { ...file, versionId: objectVersion.parse(object.VersionId) };
    },
    async remove(Key, versionId) {
      exportFilename(Key, schoolId);
      await sdk.remove(
        new DeleteObjectCommand({ Bucket: bucket, Key, VersionId: objectVersion.parse(versionId) }),
      );
    },
    async signGet(Key, seconds, versionId, signingDate = now()) {
      const filename = exportFilename(Key, schoolId);
      if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600)
        throw new Error("Invalid export lifetime");
      const url = await sdk.sign(
        new GetObjectCommand({
          Bucket: bucket,
          Key,
          VersionId: objectVersion.parse(versionId),
          ResponseContentDisposition: `attachment; filename="${filename}"`,
          ResponseCacheControl: "private, no-store",
        }),
        { expiresIn: seconds, signingDate },
      );
      return z.url({ protocol: /^https$/ }).parse(url);
    },
  };
  return { logos, receipts, exports };
}
