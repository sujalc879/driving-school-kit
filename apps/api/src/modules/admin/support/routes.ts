import { withPlatform } from "@ds/db";
import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  emptyQuerySchema,
  permissions,
  schoolIdParamsSchema,
  startSupportSchema,
  supportParamsSchema,
  supportViewSchema,
} from "./schema.js";
import { endView, startView } from "./service.js";

/** Open and leave a support view. The read-only screens themselves are in plugins/support-view. */
export async function supportRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = { roles: [...permissions.supportView] };
  api.post(
    "/v1/admin/schools/:id/support",
    {
      config,
      schema: {
        params: schoolIdParamsSchema,
        querystring: emptyQuerySchema,
        body: startSupportSchema,
        response: { 201: supportViewSchema },
      },
    },
    async (req, reply) => {
      const view = await withPlatform((tx) =>
        startView(tx, req.params.id, req.body.reason, req.session, now()),
      );
      return reply.code(201).send(view);
    },
  );
  api.delete(
    "/v1/admin/support/:viewId",
    {
      config,
      schema: {
        params: supportParamsSchema,
        querystring: emptyQuerySchema,
        body: emptyQuerySchema.nullish(),
      },
    },
    async (req, reply) => {
      await withPlatform((tx) => endView(tx, req.params.viewId, req.session, now()));
      return reply.code(204).send();
    },
  );
}
