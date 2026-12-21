import { type Tx, withSchool } from "@ds/db";
import type { SessionIdentity } from "@ds/shared/contract";
import { FORBIDDEN, SCHOOL_READ_ONLY } from "@ds/shared/errors";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { now } from "@ds/shared/time";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { afterCommit, collectPushes, publisher } from "./after-commit.js";
import { AppError } from "./errors.js";

declare module "fastify" {
  interface FastifyRequest {
    withSchool<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  }
  interface FastifyContextConfig {
    allowReadOnlyExport?: true;
  }
}

function schoolId(session: SessionIdentity | null | undefined) {
  if (!session?.schoolId) throw new AppError(403, FORBIDDEN, "School account required");
  return session.schoolId;
}

function isSchoolWrite(request: FastifyRequest): boolean {
  const { config } = request.routeOptions;
  return (
    !!request.session?.schoolId &&
    !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
    !config.authFlow &&
    !config.allowReadOnlyExport
  );
}

async function requireWritable(tx: Tx, id: string, lock: boolean) {
  // Serialize business writes and plan changes on this school's row.
  if (lock) await tx.$queryRaw`SELECT id FROM schools WHERE id = ${id}::uuid FOR UPDATE`;
  const school = await tx.school.findUniqueOrThrow({
    where: { id },
    select: { planStatus: true, planExpiresAt: true },
  });
  if (isSchoolReadOnly(school.planStatus, school.planExpiresAt, now())) {
    throw new AppError(403, SCHOOL_READ_ONLY, "This school is read-only");
  }
}

export function installSchoolContext(app: FastifyInstance) {
  const publish = publisher(app);
  app.decorateRequest("withSchool", function <T>(this: FastifyRequest, fn: (tx: Tx) => Promise<T>) {
    const id = schoolId(this.session);
    if (!isSchoolWrite(this)) return withSchool(id, fn);
    return afterCommit(
      () =>
        withSchool(id, async (tx) => {
          await requireWritable(tx, id, true);
          return collectPushes(tx, fn);
        }),
      publish,
    );
  });
  app.addHook("preHandler", async (request) => {
    if (isSchoolWrite(request)) {
      const id = schoolId(request.session);
      await withSchool(id, (tx) => requireWritable(tx, id, false));
    }
  });
}
