import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import {
  exportStateSchema,
  type ReportJob,
  type RequestExport,
  reportJobSchema,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { expect, it, vi } from "vitest";
import { afterCommit, collectJobs } from "../../../plugins/after-commit.js";
import { fixture } from "../fixtures.js";
import { requestExport } from "./service.js";

const path = "fee-reports/exports";
const input = (): RequestExport => ({
  view: "monthly",
  period: "2026-04",
  format: "xlsx",
  clientRequestId: randomUUID(),
});
const committed: ReportJob[] = [];
const owner = fixture({
  publish: async (job) => {
    const { schoolId, exportId } = reportJobSchema.parse(job);
    // A second connection can only see the outbox and its audit after commit.
    await withSchool(schoolId, async (tx) => {
      await tx.reportExport.findUniqueOrThrow({ where: { id: exportId } });
      await tx.auditLog.findFirstOrThrow({
        where: { entity: "report_export", entityId: exportId, action: "create" },
      });
    });
    committed.push({ schoolId, exportId });
  },
});
it("publishes one export only after commit", async () => {
  const { call, schoolId } = owner;
  const data = input();
  const post = (extra: object = {}) => call("POST", path, { ...data, ...extra });
  const responses = await Promise.all([post(), post()]);
  expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 202]);
  const state = exportStateSchema.parse(responses[0]?.json());
  expect(responses[1]?.json()).toEqual(state);
  expect(state).toMatchObject({ status: "pending", format: "xlsx", asOf: null, expiresAt: null });
  const replay = await post();
  expect(replay.statusCode).toBe(200);
  expect(replay.json()).toEqual(state);
  for (const change of [
    { format: "pdf" },
    { period: "2026-05" },
    { view: "yearly", period: "2026-27" },
  ]) {
    const conflict = await post(change);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe("REQUEST_CONFLICT");
  }
  expect(committed).toEqual([{ schoolId, exportId: state.id }]);
  await withSchool(schoolId, async (tx) => {
    expect(await tx.reportExport.count()).toBe(1);
    expect(await tx.auditLog.count({ where: { entity: "report_export" } })).toBe(1);
  });
});

const rollback = fixture();
it("rolls back both the audit and outbox without publishing", async () => {
  const { schoolId } = rollback;
  const publish = vi.fn(async () => {});
  await expect(
    afterCommit(
      () =>
        withSchool(schoolId, (tx) =>
          collectJobs(tx, async (tx) => {
            const actor = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
            await requestExport(tx, input(), { schoolId, actorId: actor.id, at: now() });
            throw Error("Rejected after insertion");
          }),
        ),
      publish,
      rollback.app.monitor,
    ),
  ).rejects.toThrow("Rejected after insertion");
  expect(publish).not.toHaveBeenCalled();
  await withSchool(schoolId, async (tx) => {
    expect(await tx.reportExport.count()).toBe(0);
    expect(await tx.auditLog.count()).toBe(0);
  });
});

const a = fixture(),
  b = fixture();
it("isolates report exports and every owner operation", async () => {
  const data = input();
  const state = exportStateSchema.parse((await a.call("POST", path, data)).json());
  const other = exportStateSchema.parse((await b.call("POST", path, data)).json());
  expect(other.id).not.toBe(state.id);
  for (const suffix of ["", "/download"]) {
    const foreign = await a.call("GET", `${path}/${other.id}${suffix}`);
    const missing = await a.call("GET", `${path}/${randomUUID()}${suffix}`);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual(missing.json());
    expect((await a.call("GET", `${path}/invalid${suffix}`)).statusCode).toBe(400);
    expect((await a.call("GET", `${path}/${state.id}${suffix}?key=other`)).statusCode).toBe(400);
  }
  for (const extra of [
    { format: "csv" },
    { school_id: b.schoolId },
    { period: "2026-13" },
    { clientRequestId: "bad" },
  ]) {
    expect((await a.call("POST", path, { ...data, ...extra })).statusCode).toBe(400);
  }
  const url = `${path}/${state.id}`;
  expect((await a.call("GET", url)).json()).toEqual(state);
  expect((await a.call("GET", `${url}/download`)).json().error.code).toBe("REPORT_NOT_READY");
  await withSchool(a.schoolId, (tx) =>
    tx.reportExport.update({ where: { id: state.id }, data: { status: "failed" } }),
  );
  const failed = await a.call("GET", `${url}/download`);
  expect(failed.statusCode).toBe(409);
  expect(failed.json().error.code).toBe("REPORT_FAILED");
  expect((await a.call("POST", path, data)).json()).toEqual({ ...state, status: "failed" });
});

const publish = vi.fn(async () => {
  throw Error("Redis offline");
});
const deferred = fixture({ publish });
it("leaves the pending request recoverable when publishing fails", async () => {
  const warn = vi.spyOn(deferred.app.monitor, "warn");
  try {
    const data = input();
    const response = await deferred.call("POST", path, data);
    expect(response.statusCode).toBe(202);
    const { id } = exportStateSchema.parse(response.json());
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "job_deferred",
      { queue: "reports", job: "report.export", schoolId: deferred.schoolId },
      Error("Redis offline"),
    );
    expect((await deferred.call("POST", path, data)).statusCode).toBe(200);
    expect(publish).toHaveBeenCalledTimes(1);
    expect((await deferred.call("GET", `${path}/${id}`)).json().status).toBe("pending");
  } finally {
    warn.mockRestore();
  }
});
