import { withPlatform } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { adminMessagesQuerySchema, adminMessagesSchema, permissions } from "./schema.js";
import { listMessages } from "./service.js";

export async function adminMessageRoutes(app: FastifyInstance) {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/admin/messages",
    {
      config: { roles: [...permissions.viewPlatform] },
      schema: { querystring: adminMessagesQuerySchema, response: { 200: adminMessagesSchema } },
    },
    (req) => withPlatform((tx) => listMessages(tx, req.query)),
  );
}
