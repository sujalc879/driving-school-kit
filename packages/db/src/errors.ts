import { ALREADY_EXISTS, FORBIDDEN, NOT_FOUND, SLOT_TAKEN, TIMEOUT } from "@ds/shared/errors";

const messages = {
  [ALREADY_EXISTS]: "This record already exists",
  [FORBIDDEN]: "This record is outside the current scope",
  [NOT_FOUND]: "This record does not exist",
  [SLOT_TAKEN]: "The trainer already has a class at this time",
  [TIMEOUT]: "The database operation timed out",
};

type DatabaseErrorCode = keyof typeof messages;

export class DatabaseError extends Error {
  constructor(readonly code: DatabaseErrorCode) {
    super(messages[code]);
  }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function errorInfo(error: unknown) {
  const fields = record(error);
  const meta = record(fields.meta);
  // Prisma wraps adapter-pg failures in known request errors. Unconverted
  // DriverAdapterErrors carry the same PostgreSQL information directly on cause.
  const adapter = record(record(meta.driverAdapterError).cause ?? fields.cause);
  const prismaCode = typeof fields.code === "string" ? fields.code : undefined;
  return {
    prismaCode,
    postgresCode: adapter.originalCode ?? adapter.code ?? meta.code ?? prismaCode,
    driverMessage: adapter.originalMessage ?? adapter.message ?? meta.message ?? fields.message,
    fields: record(adapter.constraint).fields ?? meta.target,
    constraint: record(adapter.constraint).index ?? fields.constraint,
  };
}

export function isClientRequestConflict(error: unknown): boolean {
  const { prismaCode, postgresCode, fields, constraint } = errorInfo(error);
  if (postgresCode !== "23505" && prismaCode !== "P2002") return false;

  const keys = [constraint, ...(Array.isArray(fields) ? fields : [fields])];
  return keys.some(
    (key) =>
      typeof key === "string" &&
      (key === "client_request_id" ||
        key === "clientRequestId" ||
        key.endsWith("_client_request_id_key")),
  );
}

export function mapDatabaseError(error: unknown): DatabaseError | undefined {
  if (error instanceof DatabaseError) return error;
  const { prismaCode, postgresCode, driverMessage } = errorInfo(error);
  if (postgresCode === "23P01") return new DatabaseError(SLOT_TAKEN);
  if (
    postgresCode === "42501" ||
    // A read-only transaction was asked to write.
    postgresCode === "25006" ||
    (typeof driverMessage === "string" &&
      /^new row violates row-level security policy\b/i.test(driverMessage))
  )
    return new DatabaseError(FORBIDDEN);
  if (postgresCode === "23505" || prismaCode === "P2002") return new DatabaseError(ALREADY_EXISTS);
  if (prismaCode === "P2025") return new DatabaseError(NOT_FOUND);
  if (prismaCode === "P2028") return new DatabaseError(TIMEOUT);
  return undefined;
}
