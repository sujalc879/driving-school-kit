import { isClientRequestConflict } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor } from "../common.js";
import { downloadReceipt } from "./download.js";
import { collections, paymentHistory } from "./queries.js";
import {
  collectionsSchema,
  downloadSchema,
  emptyQuerySchema,
  listSchema,
  ownerIdSchema,
  paymentPageSchema,
  permissions,
  recordedSchema,
  recordPaymentSchema,
  voidedSchema,
  voidPaymentSchema,
} from "./schema.js";
import { recordPayment, replayPayment, voidPayment } from "./service.js";

export async function paymentRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>(),
    config = { roles: [...permissions.managePayments] };
  api.get(
    "/v1/owner/receipt-files/:id/download",
    {
      config,
      schema: {
        params: ownerIdSchema,
        querystring: emptyQuerySchema,
        response: { 200: downloadSchema },
      },
    },
    async (req, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return downloadReceipt(req, req.params.id);
    },
  );
  api.get(
    "/v1/owner/collections",
    { config, schema: { querystring: emptyQuerySchema, response: { 200: collectionsSchema } } },
    (req) => req.withSchool((tx) => collections(tx, actor(req.session).at)),
  );
  api.post(
    "/v1/owner/payments",
    {
      config,
      schema: {
        body: recordPaymentSchema,
        querystring: emptyQuerySchema,
        response: { 200: recordedSchema, 201: recordedSchema },
      },
    },
    async (req, reply) => {
      try {
        const { created, result } = await req.withSchool((tx) =>
          recordPayment(tx, req.body, actor(req.session), "payment"),
        );
        return reply.code(created ? 201 : 200).send(result);
      } catch (error) {
        if (!isClientRequestConflict(error)) throw error;
        const prior = await req.withSchool((tx) => replayPayment(tx, req.body, "payment"));
        if (!prior) throw error;
        return reply.code(200).send(prior);
      }
    },
  );
  api.post(
    "/v1/owner/payments/:id/void",
    {
      config,
      schema: {
        params: ownerIdSchema,
        body: voidPaymentSchema,
        querystring: emptyQuerySchema,
        response: { 200: voidedSchema },
      },
    },
    (req) =>
      req.withSchool((tx) => voidPayment(tx, req.params.id, req.body.reason, actor(req.session))),
  );
  api.get(
    "/v1/owner/enrollments/:id/payments",
    {
      config,
      schema: {
        params: ownerIdSchema,
        querystring: listSchema,
        response: { 200: paymentPageSchema },
      },
    },
    (req) =>
      req.withSchool((tx) => paymentHistory(tx, req.params.id, req.query, actor(req.session).at), {
        isolationLevel: "RepeatableRead",
      }),
  );
}
