import { FORBIDDEN, TIMEOUT } from "@ds/shared/errors";
import { SettingError } from "@ds/shared/settings";
import { PrismaPg } from "@prisma/adapter-pg";
import { mapDatabaseError } from "./errors.js";
import type { Prisma } from "./generated/prisma/client.js";
import { PrismaClient } from "./generated/prisma/client.js";

export type Tx = Prisma.TransactionClient;

export type TransactionOptions = {
  isolationLevel?: "RepeatableRead";
  timeoutMs?: number;
  /** PostgreSQL itself refuses every write and row lock in this transaction. */
  readOnly?: boolean;
  /** A static operation name for diagnostics, such as "fees.report". */
  operation?: string;
};
type ConnectionRole = "user" | "admin";

const clients: Partial<Record<ConnectionRole, PrismaClient>> = {};

function clientFor(role: ConnectionRole): PrismaClient {
  const existing = clients[role];
  if (existing) return existing;

  const prefix = process.env.NODE_ENV === "test" ? "TEST_" : "";
  const variable = role === "user" ? `${prefix}DATABASE_URL` : `${prefix}DATABASE_ADMIN_URL`;
  const connectionString = process.env[variable];
  if (!connectionString) throw new SettingError(variable);

  const adapter = new PrismaPg({
    connectionString,
    connectionTimeoutMillis: 5_000,
    // Prisma can submit sibling relation reads together on one transaction connection.
    pipeline: true,
  });
  const client = new PrismaClient({ adapter });
  clients[role] = client;
  return client;
}

async function runTransaction<T>(
  role: ConnectionRole,
  entryPoint: string,
  fn: (tx: Tx) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  try {
    return await clientFor(role).$transaction(fn, {
      timeout: options?.timeoutMs ?? 10_000,
      maxWait: 5_000,
      isolationLevel: options?.isolationLevel,
    });
  } catch (error) {
    const mapped = mapDatabaseError(error);
    if (mapped?.code === FORBIDDEN || mapped?.code === TIMEOUT) {
      const label = options?.operation;
      const operation = label && /^[A-Za-z][\w.-]{0,79}$/.test(label) ? label : entryPoint;
      process.emitWarning(`${operation}: ${mapped.message}`, { code: mapped.code });
    }
    // Replay recovery needs the original unique-constraint metadata after rollback.
    throw error;
  }
}

export function withSchool<T>(
  schoolId: string,
  fn: (tx: Tx) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(schoolId)) {
    throw new TypeError("Expected a school UUID");
  }

  return runTransaction(
    "user",
    "withSchool",
    async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.school_id', ${schoolId.toLowerCase()}, true)`;
      if (options?.readOnly) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return fn(tx);
    },
    options,
  );
}

export function withPlatform<T>(
  fn: (tx: Tx) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  return runTransaction("admin", "withPlatform", fn, options);
}

// Internal entry point for the pre-authentication function and boundary tests.
export function withUnscopedUser<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runTransaction("user", "withUnscopedUser", fn);
}

export async function disconnectDatabase(): Promise<void> {
  const { user, admin } = clients;
  delete clients.user;
  delete clients.admin;
  await Promise.all([user?.$disconnect(), admin?.$disconnect()]);
}
