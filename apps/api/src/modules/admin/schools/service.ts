import type { School, Tx } from "@ds/db";
import type { SchoolList, SchoolSummary } from "@ds/shared/contract";
import { INVALID_INPUT } from "@ds/shared/errors";
import { expiryDateToInstant, instantToExpiryDate, isSchoolReadOnly } from "@ds/shared/schools";
import { z } from "zod";
import { AppError } from "../../../plugins/errors.js";
import type { createSchoolSchema, schoolListQuerySchema, updateSchoolSchema } from "./schema.js";

export const schoolSelection = {
  id: true,
  name: true,
  receiptPrefix: true,
  planStatus: true,
  planExpiresAt: true,
} as const;

type SchoolFields = Pick<School, keyof typeof schoolSelection>;

export function summary(school: SchoolFields, at: Date): SchoolSummary {
  return {
    id: school.id,
    name: school.name,
    receiptPrefix: school.receiptPrefix,
    planStatus: school.planStatus,
    expiryDate: instantToExpiryDate(school.planExpiresAt),
    readOnly: isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
  };
}

function decodeCursor(cursor: string) {
  const id = Buffer.from(cursor, "base64url").toString();
  if (Buffer.from(id).toString("base64url") !== cursor || !z.uuid().safeParse(id).success) {
    throw new AppError(400, INVALID_INPUT, "Invalid schools cursor");
  }
  return id;
}

export async function listSchools(
  tx: Tx,
  query: z.infer<typeof schoolListQuerySchema>,
  at: Date,
): Promise<SchoolList> {
  const rows = await tx.school.findMany({
    select: { ...schoolSelection, whatsappAccount: { select: { status: true } } },
    orderBy: { id: "asc" },
    take: query.limit + 1,
    where: query.cursor ? { id: { gt: decodeCursor(query.cursor) } } : {},
  });
  const items = rows.slice(0, query.limit).map((row) => ({
    ...summary(row, at),
    whatsapp: row.whatsappAccount?.status ?? ("disconnected" as const),
  }));
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      last && rows.length > items.length ? Buffer.from(last.id).toString("base64url") : null,
  };
}

type CreateInput = z.infer<typeof createSchoolSchema>;

export async function createSchool(
  tx: Tx,
  input: Omit<CreateInput, "owner">,
  owner: Omit<CreateInput["owner"], "temporaryPassword">,
  passwordHash: string,
  actorId: string,
  at: Date,
) {
  const school = await tx.school.create({
    data: {
      name: input.name,
      receiptPrefix: input.receiptPrefix,
      planStatus: input.planStatus,
      planExpiresAt: expiryDateToInstant(input.expiryDate),
    },
    select: schoolSelection,
  });
  const user = await tx.user.create({
    data: {
      schoolId: school.id,
      role: "owner",
      name: owner.name,
      email: owner.email,
      phoneE164: owner.phone,
      passwordHash,
      mustChangePassword: true,
    },
    select: { id: true },
  });
  await tx.auditLog.createMany({
    data: [
      {
        schoolId: school.id,
        entityId: school.id,
        actorId,
        action: "create",
        entity: "school",
        at,
        after: {
          name: school.name,
          receiptPrefix: school.receiptPrefix,
          planStatus: school.planStatus,
          expiryDate: input.expiryDate,
        },
      },
      {
        schoolId: school.id,
        entityId: user.id,
        actorId,
        action: "create",
        entity: "user",
        at,
        after: { role: "owner", mustChangePassword: true },
      },
    ],
  });
  return { school: summary(school, at), ownerId: user.id };
}

export async function updateSchool(
  tx: Tx,
  id: string,
  input: z.infer<typeof updateSchoolSchema>,
  actorId: string,
  at: Date,
) {
  await tx.$queryRaw`SELECT id FROM public.schools WHERE id = ${id}::uuid FOR UPDATE`;
  const before = await tx.school.findUniqueOrThrow({ where: { id }, select: schoolSelection });
  const expiry =
    input.expiryDate === undefined ? before.planExpiresAt : expiryDateToInstant(input.expiryDate);
  const reactivating =
    input.expiryDate !== undefined &&
    before.planStatus === "expired" &&
    (expiry === null || expiry > at);
  const school = await tx.school.update({
    where: { id },
    select: schoolSelection,
    data: {
      planStatus: input.planStatus ?? (reactivating ? "active" : before.planStatus),
      planExpiresAt: expiry,
    },
  });
  const changes = (row: SchoolFields) => ({
    planStatus: row.planStatus,
    expiryDate: instantToExpiryDate(row.planExpiresAt),
  });
  await tx.auditLog.create({
    data: {
      schoolId: id,
      entityId: id,
      actorId,
      action: "update",
      entity: "school",
      at,
      before: changes(before),
      after: changes(school),
    },
  });
  return summary(school, at);
}
