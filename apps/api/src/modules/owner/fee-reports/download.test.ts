import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withSchool } from "@ds/db";
import * as storage from "@ds/integrations/storage";
import { type ExportMetadata, exportStateSchema, type RequestExport } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { expect, it, vi } from "vitest";
import { startSession } from "../../auth/session.js";
import { fixture } from "../fixtures.js";

const request = (): RequestExport => ({
  view: "quarterly",
  period: "2025-26-Q4",
  format: "pdf",
  clientRequestId: randomUUID(),
});
const path = "fee-reports/exports";

async function ready(
  schoolId: string,
  id: string,
  data: RequestExport,
  versionId: string | null = null,
) {
  const { view, period, format } = data;
  const bytes = Buffer.from(format === "pdf" ? "%PDF-example" : "PK\x03\x04example");
  const key = storage.exportKey(schoolId, id, format);
  const publishedAt = now();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const expiresAt = new Date(+publishedAt + 86_400_000);
  const metadata: ExportMetadata = {
    view,
    period,
    format,
    exportId: id,
    sha256,
    asOf: publishedAt.toISOString(),
    publishedAt: publishedAt.toISOString(),
  };
  await withSchool(schoolId, (tx) =>
    tx.reportExport.update({
      where: { id },
      data: {
        status: "ready",
        fileKey: key,
        sha256,
        asOf: publishedAt,
        publishedAt,
        expiresAt,
        versionId,
      },
    }),
  );
  return { bytes, metadata, expiresAt, key };
}

const publish = vi.fn(async () => {});
const owner = fixture({ publish });
it("permits collection reads, requests, polling and downloads on active and read-only plans", async () => {
  const { schoolId, call } = owner;
  const root = await mkdtemp(join(tmpdir(), "fee-download-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  try {
    for (const [planStatus, planExpiresAt] of [
      ["active", null],
      ["expired", null],
      ["active", now()],
      ["suspended", null],
    ] as const) {
      await withSchool(schoolId, (tx) =>
        tx.school.update({ where: { id: schoolId }, data: { planStatus, planExpiresAt } }),
      );
      if (planStatus !== "active" || planExpiresAt) {
        const denied = await call("POST", "courses", { name: "Disabled", feePaise: 1000 });
        expect(denied.json().error.code).toBe("SCHOOL_READ_ONLY");
      }
      expect((await call("GET", "fee-reports?view=quarterly&period=2025-26-Q4")).statusCode).toBe(
        200,
      );
      const data = request();
      if (planStatus === "suspended") data.format = "xlsx";
      const result = await call("POST", path, data);
      expect(result.statusCode).toBe(202);
      const state = exportStateSchema.parse(result.json());
      expect(publish).toHaveBeenCalledWith({ schoolId, exportId: state.id });
      const { key, bytes, metadata, expiresAt } = await ready(schoolId, state.id, data);
      await storage.exportStore(schoolId).putIfAbsent(key, bytes, metadata);
      const status = await call("GET", `${path}/${state.id}`);
      expect(status.json()).toEqual({
        ...state,
        status: "ready",
        asOf: metadata.asOf,
        expiresAt: expiresAt.toISOString(),
      });
      const download = await call("GET", `${path}/${state.id}/download`);
      for (const response of [result, status, download])
        expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(download.json()).toEqual({
        kind: "local",
        format: data.format,
        filename: storage.exportFilename(key, schoolId),
        base64: bytes.toString("base64"),
      });
    }
    expect(publish).toHaveBeenCalledTimes(4);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

const s3 = fixture();
it("signs only a verified version and bounds access even before cleanup", async () => {
  const { schoolId, call, app } = s3;
  const input = request();
  const { id } = exportStateSchema.parse((await call("POST", path, input)).json());
  const url = `${path}/${id}`;
  const versionId = "v1";
  const { metadata, bytes, key, expiresAt } = await ready(schoolId, id, input, versionId);
  const current = { metadata, bytes, versionId };
  const signGet = vi.fn(async () => "https://example.test/download");
  const read = vi.fn(async () => current);
  const mock = vi.spyOn(storage, "exportStore").mockReturnValue({
    ...storage.exportStore(schoolId),
    read,
    signGet,
  });
  const before = now();
  try {
    const get = (token?: string) => call("GET", `${url}/download`, undefined, token);
    for (const other of [
      { ...current, versionId: "v2" },
      { ...current, metadata: { ...metadata, period: "2026-27-Q4" } },
      { ...current, metadata: { ...metadata, sha256: "0".repeat(64) } },
    ]) {
      read.mockResolvedValueOnce(other);
      expect((await get()).statusCode).toBe(503);
    }
    expect(signGet).not.toHaveBeenCalled();
    const download = await get();
    expect(download.json()).toMatchObject({
      kind: "s3",
      format: "pdf",
      expiresAt: new Date(+before + 3600_000).toISOString(),
    });
    expect(signGet).toHaveBeenCalledWith(key, 3600, versionId, before);
    setTestNow(new Date(+expiresAt - 60000).toISOString());
    const token = await withSchool(schoolId, async (tx) => {
      const user = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
      return (await startSession(tx, app.authCrypto, user, "android")).accessToken;
    });
    expect((await get(token)).json().expiresAt).toBe(expiresAt.toISOString());
    expect(signGet).toHaveBeenCalledWith(key, 60, versionId, now());
    setTestNow(new Date(+expiresAt - 500).toISOString());
    expect((await get(token)).statusCode).toBe(410);
    expect(signGet).toHaveBeenCalledTimes(2);
    setTestNow(expiresAt.toISOString());
    read.mockClear();
    const expired = await get(token);
    expect(expired.statusCode).toBe(410);
    expect(expired.json().error.code).toBe("REPORT_EXPIRED");
    expect((await call("GET", url, undefined, token)).json().status).toBe("expired");
    expect((await call("POST", path, input, token)).json()).toMatchObject({
      id,
      status: "expired",
    });
    expect(read).not.toHaveBeenCalled();
  } finally {
    setTestNow(before.toISOString());
    mock.mockRestore();
  }
});
