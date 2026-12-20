import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor, calendarWrite, config } from "../common.js";
import { readLogo, saveLogo } from "./logo.js";
import {
  logoSchema,
  emptyQuerySchema as querystring,
  settingsSchema,
  updateSettingsSchema,
} from "./schema.js";
import { settings, update } from "./service.js";
export async function settingsRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>(),
    path = "/v1/owner/settings",
    logo = `${path}/logo`;
  api.get(path, { config, schema: { querystring, response: { 200: settingsSchema } } }, (req) =>
    req.withSchool((tx) => settings(tx, now())),
  );
  api.patch(
    path,
    {
      config,
      schema: { querystring, body: updateSettingsSchema, response: { 200: settingsSchema } },
    },
    (req) => calendarWrite(req, (tx) => update(tx, req.body, actor(req.session))),
  );
  api.get(
    logo,
    { config, schema: { querystring, response: { 200: logoSchema } } },
    (req, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return readLogo(req);
    },
  );
  api.put(
    logo,
    { config, bodyLimit: 710000, schema: { querystring, body: logoSchema } },
    async (req, reply) => {
      await saveLogo(req, req.body);
      return reply.code(204).send();
    },
  );
  api.delete(
    logo,
    { config, schema: { body: querystring.nullish(), querystring } },
    async (req, reply) => {
      await saveLogo(req);
      return reply.code(204).send();
    },
  );
}
