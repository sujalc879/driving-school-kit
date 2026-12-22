import { mapDatabaseError, type Tx } from "@ds/db";
import { permissions, type SessionIdentity } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../plugins/errors.js";
export const config = { roles: [...permissions.manageSetup] };
export function actor(session: SessionIdentity) {
  if (!session.schoolId) throw new AppError(403, "FORBIDDEN", "School account required");
  return { schoolId: session.schoolId, actorId: session.userId, at: now() };
}
export type Actor = ReturnType<typeof actor>;
export function missing(): never {
  throw new AppError(404, "NOT_FOUND", "This record does not exist");
}
export function invalid(message: string): never {
  throw new AppError(400, "INVALID_INPUT", message);
}
type Snapshot = Record<string, string | number | boolean | null | string[]>;
export async function audit(
  tx: Tx,
  who: Actor,
  entity: string,
  entityId: string,
  action: string,
  before?: Snapshot,
  after?: Snapshot,
) {
  const { id } = await tx.auditLog.create({
    data: { ...who, entity, entityId, action, before, after },
    select: { id: true },
  });
  return id;
}
export type PageQuery = { cursor?: string; limit: number };
export function paging({ cursor, limit }: PageQuery) {
  return { take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) };
}
export function page<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? (rows[limit - 1]?.id ?? null) : null,
  };
}

export async function calendarWrite<T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) {
  try {
    return await req.withSchool(fn);
  } catch (error) {
    if (mapDatabaseError(error)?.code !== "SLOT_TAKEN") throw error;
    return req.withSchool(fn);
  }
}
