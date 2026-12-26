import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  registerDeviceSchema as body,
  permissions,
  emptyQuerySchema as querystring,
} from "./schema.js";
import { registerDevice, removeDevice } from "./service.js";

export async function deviceRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = {
    roles: [...permissions.registerDevice],
    allowReadOnlySchool: true as const,
  };
  api.post("/v1/devices", { config, schema: { querystring, body } }, async (req, reply) => {
    // The version guard has already checked this header.
    const version = String(req.headers["x-app-version"]);
    await req.withSchool((tx) =>
      registerDevice(tx, req.session, req.body.expoPushToken, version, now()),
    );
    return reply.code(204).send();
  });
  api.delete(
    "/v1/devices",
    { config, schema: { querystring, body: querystring.nullish() } },
    async (req, reply) => {
      await req.withSchool((tx) => removeDevice(tx, req.session));
      return reply.code(204).send();
    },
  );
}
