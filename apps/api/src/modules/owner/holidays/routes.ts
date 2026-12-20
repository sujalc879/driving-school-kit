import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor, calendarWrite, config } from "../common.js";
import {
  createHolidaySchema,
  holidaySchema,
  holidaysSchema,
  listSchema,
  ownerIdSchema as params,
  emptyQuerySchema as querystring,
  updateHolidaySchema,
} from "./schema.js";
import { create, list, remove, update } from "./service.js";
export async function holidaysRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>(),
    path = "/v1/owner/holidays";
  api.get(
    path,
    { config, schema: { querystring: listSchema, response: { 200: holidaysSchema } } },
    (req) => req.withSchool((tx) => list(tx, req.query)),
  );
  api.post(
    path,
    {
      config,
      schema: { querystring, body: createHolidaySchema, response: { 201: holidaySchema } },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(await calendarWrite(req, (tx) => create(tx, req.body, actor(req.session)))),
  );
  api.patch(
    `${path}/:id`,
    {
      config,
      schema: { querystring, params, body: updateHolidaySchema, response: { 200: holidaySchema } },
    },
    (req) => req.withSchool((tx) => update(tx, req.params.id, req.body.reason, actor(req.session))),
  );
  api.delete(
    `${path}/:id`,
    { config, schema: { body: querystring.nullish(), querystring, params } },
    async (req, reply) => {
      await calendarWrite(req, (tx) => remove(tx, req.params.id, actor(req.session)));
      return reply.code(204).send();
    },
  );
}
