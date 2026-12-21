import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  ownerIdSchema as params,
  permissions,
  emptyQuerySchema as querystring,
  tickResultSchema,
  tickSchema,
  undoResultSchema,
} from "./schema.js";
import { tickLesson } from "./service.js";
import { undoTick } from "./undo.js";
export async function tickRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  for (const role of permissions.classActions) {
    const config = { roles: [role] },
      path = `/v1/${role}/ticks`;
    api.post(
      path,
      {
        config,
        schema: {
          querystring,
          body: tickSchema,
          response: { 200: tickResultSchema, 201: tickResultSchema },
        },
      },
      async (req, reply) => {
        const { created, result } = await req.withSchool((tx) =>
          tickLesson(tx, req.body, req.session, now),
        );
        return reply.code(created ? 201 : 200).send(result);
      },
    );
    api.delete(
      `${path}/:id`,
      {
        config,
        schema: {
          params,
          querystring,
          body: querystring.nullish(),
          response: { 200: undoResultSchema },
        },
      },
      (req) => req.withSchool((tx) => undoTick(tx, req.params.id, req.session, now)),
    );
  }
}
