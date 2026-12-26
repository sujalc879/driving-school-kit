import { withPlatform } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { auditPageSchema, auditQuerySchema, permissions } from "./schema.js";
import { searchAudit } from "./service.js";

export async function auditRoutes(app: FastifyInstance) {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/admin/audit",
    {
      config: { roles: [...permissions.viewPlatform] },
      schema: { querystring: auditQuerySchema, response: { 200: auditPageSchema } },
    },
    (req) => withPlatform((tx) => searchAudit(tx, req.query)),
  );
}
