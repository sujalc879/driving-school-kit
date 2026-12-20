import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor, config } from "../common.js";
import {
  courseSchema,
  coursesSchema,
  createCourseSchema,
  listSchema,
  ownerIdSchema as params,
  emptyQuerySchema as querystring,
  updateCourseSchema,
} from "./schema.js";
import { create, get, list, update } from "./service.js";
export async function coursesRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>(),
    path = "/v1/owner/courses";
  api.get(
    path,
    { config, schema: { querystring: listSchema, response: { 200: coursesSchema } } },
    (req) => req.withSchool((tx) => list(tx, req.query)),
  );
  api.get(
    `${path}/:id`,
    { config, schema: { querystring, params, response: { 200: courseSchema } } },
    (req) => req.withSchool((tx) => get(tx, req.params.id)),
  );
  api.post(
    path,
    { config, schema: { querystring, body: createCourseSchema, response: { 201: courseSchema } } },
    async (req, reply) =>
      reply.code(201).send(await req.withSchool((tx) => create(tx, req.body, actor(req.session)))),
  );
  api.patch(
    `${path}/:id`,
    {
      config,
      schema: { querystring, params, body: updateCourseSchema, response: { 200: courseSchema } },
    },
    (req) => req.withSchool((tx) => update(tx, req.params.id, req.body, actor(req.session))),
  );
}
