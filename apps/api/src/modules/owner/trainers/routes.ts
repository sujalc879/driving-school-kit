import { hash } from "@node-rs/argon2";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor, config } from "../common.js";
import {
  createTrainerSchema,
  listSchema,
  ownerIdSchema as params,
  emptyQuerySchema as querystring,
  resetTrainerSchema,
  trainerSchema,
  trainersSchema,
  updateTrainerSchema,
} from "./schema.js";
import { changeAccess, create, edit, list } from "./service.js";
export async function trainersRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>(),
    path = "/v1/owner/trainers";
  api.get(
    path,
    { config, schema: { querystring: listSchema, response: { 200: trainersSchema } } },
    (req) => req.withSchool((tx) => list(tx, req.query)),
  );
  api.post(
    path,
    {
      config,
      schema: { querystring, body: createTrainerSchema, response: { 201: trainerSchema } },
    },
    async (req, reply) => {
      const { temporaryPassword, ...contact } = req.body;
      const digest = await hash(temporaryPassword);
      return reply
        .code(201)
        .send(await req.withSchool((tx) => create(tx, contact, digest, actor(req.session))));
    },
  );
  api.patch(
    `${path}/:id`,
    {
      config,
      schema: { querystring, params, body: updateTrainerSchema, response: { 200: trainerSchema } },
    },
    (req) => req.withSchool((tx) => edit(tx, req.params.id, req.body, actor(req.session))),
  );
  api.post(
    `${path}/:id/reset-password`,
    { config, schema: { querystring, params, body: resetTrainerSchema } },
    async (req, reply) => {
      const digest = await hash(req.body.temporaryPassword);
      await req.withSchool((tx) => changeAccess(tx, req.params.id, actor(req.session), digest));
      return reply.code(204).send();
    },
  );
  api.post(
    `${path}/:id/deactivate`,
    { config, schema: { querystring, params, body: querystring } },
    async (req, reply) => {
      await req.withSchool((tx) => changeAccess(tx, req.params.id, actor(req.session)));
      return reply.code(204).send();
    },
  );
}
