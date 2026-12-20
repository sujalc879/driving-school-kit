import { withPlatform } from "@ds/db";
import { permissions } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { hash } from "@node-rs/argon2";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  createSchoolResponseSchema,
  createSchoolSchema,
  emptyQuerySchema,
  schoolIdParamsSchema,
  schoolListQuerySchema,
  schoolListSchema,
  schoolSummarySchema,
  updateSchoolSchema,
} from "./schema.js";
import { createSchool, listSchools, updateSchool } from "./service.js";

export async function adminSchoolsRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = { roles: [...permissions.manageSchools] };
  const path = "/v1/admin/schools";
  api.get(
    path,
    {
      config,
      schema: { querystring: schoolListQuerySchema, response: { 200: schoolListSchema } },
    },
    (req) => withPlatform((tx) => listSchools(tx, req.query, now())),
  );

  api.post(
    path,
    {
      config,
      schema: {
        querystring: emptyQuerySchema,
        body: createSchoolSchema,
        response: { 201: createSchoolResponseSchema },
      },
    },
    async (req, reply) => {
      const {
        owner: { temporaryPassword, ...owner },
        ...school
      } = req.body;
      const passwordHash = await hash(temporaryPassword);
      const result = await withPlatform((tx) =>
        createSchool(tx, school, owner, passwordHash, req.session.userId, now()),
      );
      return reply.code(201).send(result);
    },
  );

  api.patch(
    `${path}/:id`,
    {
      config,
      schema: {
        params: schoolIdParamsSchema,
        querystring: emptyQuerySchema,
        body: updateSchoolSchema,
        response: { 200: schoolSummarySchema },
      },
    },
    (req) =>
      withPlatform((tx) => updateSchool(tx, req.params.id, req.body, req.session.userId, now())),
  );
}
