import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, expect, it, vi } from "vitest";
import { disconnectDatabase, withSchool } from "../src/client.js";
import { isClientRequestConflict, mapDatabaseError } from "../src/errors.js";

afterAll(disconnectDatabase);

it.each([
  [{ code: "23P01" }, "SLOT_TAKEN"],
  [
    { code: "P2039", meta: { driverAdapterError: { cause: { originalCode: "23P01" } } } },
    "SLOT_TAKEN",
  ],
  [{ code: "23505" }, "ALREADY_EXISTS"],
  [{ code: "P2002" }, "ALREADY_EXISTS"],
  [{ code: "42501" }, "FORBIDDEN"],
  [{ code: "P2010", meta: { code: "42501" } }, "FORBIDDEN"],
  [{ cause: { kind: "postgres", code: "42501" } }, "FORBIDDEN"],
  [new Error('new row violates row-level security policy for table "students"'), "FORBIDDEN"],
  [{ code: "P2025" }, "NOT_FOUND"],
  [{ code: "P2028" }, "TIMEOUT"],
] as const)("maps error %# to its application code", (error, expectedCode) => {
  expect(mapDatabaseError(error)?.code).toBe(expectedCode);
});

it("leaves unrelated database and application errors for their caller", () => {
  expect(mapDatabaseError({ code: "23514" })).toBeUndefined();
  expect(mapDatabaseError(new Error("Enrollment cannot be cancelled"))).toBeUndefined();
});

it("recognizes a replay from PostgreSQL, Prisma and wrapped raw queries", () => {
  expect(
    isClientRequestConflict({
      code: "23505",
      constraint: "payments_school_id_client_request_id_key",
    }),
  ).toBe(true);
  expect(
    isClientRequestConflict({ code: "P2002", meta: { target: ["schoolId", "clientRequestId"] } }),
  ).toBe(true);
  const adapterCause = {
    originalCode: "23505",
    constraint: { index: "enrollments_school_id_client_request_id_key" },
  };
  expect(
    isClientRequestConflict({
      code: "P2010",
      meta: { driverAdapterError: { cause: adapterCause } },
    }),
  ).toBe(true);
  expect(
    isClientRequestConflict({ code: "23505", constraint: "payments_school_id_receipt_no_key" }),
  ).toBe(false);
  expect(isClientRequestConflict({ code: "P2025" })).toBe(false);
});

it("logs a tenant policy violation without the submitted row or driver details", async () => {
  const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
  try {
    const operation = withSchool(
      randomUUID(),
      (tx) => tx.$executeRaw`
      INSERT INTO schools (id, name, receipt_prefix)
      VALUES (${randomUUID()}::uuid, 'sensitive submitted name', 'TEST')
    `,
      { operation: "schools.create" },
    );
    await expect(operation).rejects.toBeDefined();
    expect(warning).toHaveBeenCalledWith(
      "schools.create: This record is outside the current scope",
      { code: "FORBIDDEN" },
    );
  } finally {
    warning.mockRestore();
  }
});

it("reports the name of an expired interactive transaction", async () => {
  const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
  try {
    const operation = withSchool(
      randomUUID(),
      async (tx) => {
        await delay(250);
        return tx.$queryRaw`SELECT 1`;
      },
      { timeoutMs: 100, operation: "fees.report" },
    );
    await expect(operation).rejects.toMatchObject({ code: "P2028" });
    expect(warning).toHaveBeenCalledWith("fees.report: The database operation timed out", {
      code: "TIMEOUT",
    });
  } finally {
    warning.mockRestore();
  }
});
