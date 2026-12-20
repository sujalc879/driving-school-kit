import {
  authResponseSchema,
  changePasswordSchema,
  emptyQuerySchema,
  loginSchema,
  refreshSchema,
  signedInSchema,
} from "@ds/shared/contract";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { changePassword, login } from "./password.js";
import { type Realm, refreshOrLogout } from "./session.js";

export function sessionRoutes(app: FastifyInstance, realm: Realm) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const prefix = realm === "admin" ? "/v1/admin/auth" : "/v1/auth";
  const config = { authFlow: true };
  routes.post(
    `${prefix}/refresh`,
    {
      config,
      schema: {
        querystring: emptyQuerySchema,
        body: refreshSchema,
        response: { 200: signedInSchema },
      },
    },
    async (req, reply) => {
      const result = await refreshOrLogout(app, realm, req, reply, req.body, false);
      if (!result) throw new Error("Unexpected logout during refresh");
      return result;
    },
  );
  routes.post(
    `${prefix}/logout`,
    { config, schema: { querystring: emptyQuerySchema, body: refreshSchema } },
    async (req, reply) => {
      await refreshOrLogout(app, realm, req, reply, req.body, true);
      return reply.code(204).send();
    },
  );
  routes.post(
    `${prefix}/change-password`,
    {
      config,
      schema: {
        querystring: emptyQuerySchema,
        body: changePasswordSchema,
        response: { 200: signedInSchema },
      },
    },
    async (req, reply) => {
      const result = await changePassword(app, req, reply, realm, req.body);
      return reply.send(result);
    },
  );
}
export async function registerAuthRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  routes.post(
    "/v1/auth/login",
    {
      config: { authFlow: true },
      schema: {
        querystring: emptyQuerySchema,
        body: loginSchema,
        response: { 200: authResponseSchema },
      },
    },
    async (req, reply) => {
      return login(app, req, reply, req.body);
    },
  );
  sessionRoutes(app, "school");
}
