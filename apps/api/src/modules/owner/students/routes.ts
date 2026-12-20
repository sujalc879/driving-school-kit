import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor, config } from "../common.js";
import { reassign, remove } from "./lifecycle.js";
import {
  deleteStudentSchema,
  ownerIdSchema as params,
  emptyQuerySchema as querystring,
  reassignedSchema,
  reassignSchema,
  studentDetailSchema,
  studentListQuerySchema,
  studentsSchema,
  updateStudentSchema,
} from "./schema.js";
import { detail, edit, list } from "./service.js";
export async function studentsRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>(),
    path = "/v1/owner/students";
  api.get(
    path,
    { config, schema: { querystring: studentListQuerySchema, response: { 200: studentsSchema } } },
    (req) => req.withSchool((tx) => list(tx, req.query)),
  );
  api.get(
    `${path}/:id`,
    { config, schema: { querystring, params, response: { 200: studentDetailSchema } } },
    (req) => req.withSchool((tx) => detail(tx, req.params.id)),
  );
  api.patch(
    `${path}/:id`,
    {
      config,
      schema: {
        querystring,
        params,
        body: updateStudentSchema,
        response: { 200: studentDetailSchema },
      },
    },
    (req) => req.withSchool((tx) => edit(tx, req.params.id, req.body, actor(req.session))),
  );
  api.delete(
    `${path}/:id`,
    {
      config,
      schema: {
        body: querystring.nullish(),
        querystring,
        params,
        response: { 200: deleteStudentSchema },
      },
    },
    (req) => req.withSchool((tx) => remove(tx, req.params.id, actor(req.session))),
  );
  api.patch(
    "/v1/owner/enrollments/:id/trainer",
    {
      config,
      schema: { querystring, params, body: reassignSchema, response: { 200: reassignedSchema } },
    },
    (req) =>
      req.withSchool((tx) => reassign(tx, req.params.id, req.body.trainerId, actor(req.session))),
  );
}
