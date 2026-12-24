import { isClientRequestConflict } from "@ds/db";
import type { WhatsappServer } from "@ds/integrations/whatsapp";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { checkTransport, forbidden } from "../../auth/session.js";
import { actor } from "../common.js";
import {
  acceptedSchema,
  challengeSchema,
  connectSchema,
  emptyQuerySchema,
  permissions,
  requestIdSchema,
  signupAttemptSchema,
  whatsappStateSchema,
} from "./schema.js";
import {
  connectWhatsapp,
  replaySignup,
  replayTest,
  requestOwnerTest,
  startSignup,
} from "./service.js";
import { whatsappState } from "./state.js";

/** Meta's popup runs in the browser, so only the app's own web page may use its result. */
function requireWeb(req: FastifyRequest) {
  if (req.session.platform !== "web") throw forbidden();
  checkTransport(req, "web");
}

type Options = { whatsapp: WhatsappServer; webUrl: string };
export async function whatsappRoutes(app: FastifyInstance, { whatsapp, webUrl }: Options) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = { roles: [...permissions.manageWhatsApp] };
  const path = "/v1/owner/whatsapp";
  const querystring = emptyQuerySchema;
  api.addHook("onRequest", async (_req, reply) => {
    reply.header("Cache-Control", "private, no-store");
  });
  api.get(
    path,
    { config, schema: { querystring, response: { 200: whatsappStateSchema } } },
    (req) => req.withSchool((tx) => whatsappState(tx, actor(req.session), whatsapp, webUrl)),
  );
  api.post(
    `${path}/signup`,
    {
      config,
      schema: {
        querystring,
        body: requestIdSchema,
        response: { 200: signupAttemptSchema, 201: signupAttemptSchema },
      },
    },
    async (req, reply) => {
      requireWeb(req);
      await app.authState.limit(reply, "whatsapp-signup", req.session.userId, 20, 3600);
      try {
        const { created, result } = await req.withSchool((tx) =>
          startSignup(tx, req.body, req.session, whatsapp),
        );
        return reply.code(created ? 201 : 200).send(result);
      } catch (error) {
        if (!isClientRequestConflict(error)) throw error;
        const prior = await req.withSchool((tx) =>
          replaySignup(tx, req.body, req.session, whatsapp),
        );
        if (!prior) throw error;
        return reply.code(200).send(prior);
      }
    },
  );
  api.post(
    `${path}/connect`,
    {
      config,
      schema: {
        querystring,
        body: connectSchema,
        response: { 200: acceptedSchema, 202: acceptedSchema },
      },
    },
    async (req, reply) => {
      requireWeb(req);
      const { created, result } = await req.withSchool((tx) =>
        connectWhatsapp(tx, req.body, req.session, whatsapp),
      );
      return reply.code(created ? 202 : 200).send(result);
    },
  );
  api.post(
    `${path}/test`,
    {
      config,
      schema: {
        querystring,
        body: requestIdSchema,
        response: { 200: challengeSchema, 201: challengeSchema },
      },
    },
    async (req, reply) => {
      await app.authState.limit(reply, "whatsapp-test", req.session.userId, 10, 3600);
      try {
        const { created, result } = await req.withSchool((tx) =>
          requestOwnerTest(tx, req.body, req.session, whatsapp),
        );
        return reply.code(created ? 201 : 200).send(result);
      } catch (error) {
        if (!isClientRequestConflict(error)) throw error;
        const prior = await req.withSchool((tx) => replayTest(tx, req.body, actor(req.session)));
        if (!prior) throw error;
        return reply.code(200).send(prior);
      }
    },
  );
}
