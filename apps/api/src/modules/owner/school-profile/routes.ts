import { permissions } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  emptyQuerySchema,
  schoolAccessSchema,
  schoolProfileSchema,
  updateSchoolProfileSchema,
} from "./schema.js";
import { renameSchool, schoolAccess, schoolProfile } from "./service.js";

export async function ownerSchoolProfileRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = { roles: [...permissions.manageSchoolProfile] };
  const path = "/v1/owner/school-profile";
  api.get(
    path,
    {
      config,
      schema: { querystring: emptyQuerySchema, response: { 200: schoolProfileSchema } },
    },
    (req) => req.withSchool((tx) => schoolProfile(tx, now())),
  );

  api.get(
    "/v1/owner/access",
    { config, schema: { querystring: emptyQuerySchema, response: { 200: schoolAccessSchema } } },
    (req) => req.withSchool((tx) => schoolAccess(tx, now())),
  );

  api.patch(
    path,
    {
      config,
      schema: {
        querystring: emptyQuerySchema,
        body: updateSchoolProfileSchema,
        response: { 200: schoolProfileSchema },
      },
    },
    (req) => req.withSchool((tx) => renameSchool(tx, req.body.name, req.session.userId, now())),
  );
}
