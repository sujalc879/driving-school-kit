import type { WhatsappServer } from "@ds/integrations/whatsapp";
import type { FastifyInstance } from "fastify";
import { auditRoutes } from "./audit/routes.js";
import type { JobReader } from "./jobs/reader.js";
import { jobRoutes } from "./jobs/routes.js";
import { adminMessageRoutes } from "./messages/routes.js";
import { adminSchoolsRoutes } from "./schools/routes.js";
import { supportRoutes } from "./support/routes.js";
import { templateRoutes } from "./templates/routes.js";

/** Everything a signed-in admin can open. Sign-in itself has its own routes. */
export async function adminRoutes(
  app: FastifyInstance,
  { whatsapp, jobs }: { whatsapp: WhatsappServer; jobs: JobReader },
) {
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("Cache-Control", "private, no-store");
  });
  await app.register(adminSchoolsRoutes, { whatsapp });
  await app.register(adminMessageRoutes);
  await app.register(jobRoutes, { jobs });
  await app.register(templateRoutes);
  await app.register(auditRoutes);
  await app.register(supportRoutes);
}
