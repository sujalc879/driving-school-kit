import { isClientRequestConflict } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor, config } from "../common.js";
import { admissionSchema, admittedSchema, emptyQuerySchema } from "./schema.js";
import { admit, lookup } from "./service.js";
export async function admissionsRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  api.post(
    "/v1/owner/admissions",
    {
      config,
      schema: {
        querystring: emptyQuerySchema,
        body: admissionSchema,
        response: { 200: admittedSchema, 201: admittedSchema },
      },
    },
    async (req, reply) => {
      try {
        const { created, ids } = await req.withSchool((tx) =>
          admit(tx, req.body, actor(req.session)),
        );
        return reply.code(created ? 201 : 200).send(ids);
      } catch (error) {
        if (!isClientRequestConflict(error)) throw error;
        const original = await req.withSchool((tx) => lookup(tx, req.body.clientRequestId));
        if (!original) throw error;
        return reply.code(200).send(original);
      }
    },
  );
}
