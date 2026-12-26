import { withPlatform, withSchool } from "@ds/db";
import type { WhatsappServer } from "@ds/integrations/whatsapp";
import { permissions } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { hash } from "@node-rs/argon2";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { schoolDetail } from "./detail.js";
import {
  createSchoolResponseSchema,
  createSchoolSchema,
  emptyQuerySchema,
  schoolDetailSchema,
  schoolIdParamsSchema,
  schoolListQuerySchema,
  schoolListSchema,
  schoolSummarySchema,
  updateSchoolSchema,
} from "./schema.js";
import { createSchool, listSchools, updateSchool } from "./service.js";

export async function adminSchoolsRoutes(
  app: FastifyInstance,
  { whatsapp }: { whatsapp: WhatsappServer },
) {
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

  api.get(
    `${path}/:id`,
    {
      config: { roles: [...permissions.viewPlatform] },
      schema: {
        params: schoolIdParamsSchema,
        querystring: emptyQuerySchema,
        response: { 200: schoolDetailSchema },
      },
    },
    (req) => {
      const who = { schoolId: req.params.id, actorId: req.session.userId, at: now() };
      return withSchool(who.schoolId, (tx) => schoolDetail(tx, who, whatsapp));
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
