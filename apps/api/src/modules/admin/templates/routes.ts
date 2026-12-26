import { withPlatform } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { adminTemplatesSchema, emptyQuerySchema, permissions } from "./schema.js";
import { templateOverview } from "./service.js";

export async function templateRoutes(app: FastifyInstance) {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/admin/templates",
    {
      config: { roles: [...permissions.viewPlatform] },
      schema: { querystring: emptyQuerySchema, response: { 200: adminTemplatesSchema } },
    },
    () => withPlatform(templateOverview),
  );
}
