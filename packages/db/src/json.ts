import { Prisma } from "./generated/prisma/client.js";

/** SQL NULL in a nullable JSON column. Prisma keeps it apart from a JSON null. */
export const noJson = Prisma.DbNull;
