import { isClientRequestConflict } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { actor } from "../common.js";
import { downloadExport } from "./download.js";
import {
  emptyQuerySchema,
  exportDownloadSchema,
  exportStateSchema,
  feeReportQuerySchema,
  feeReportSchema,
  ownerIdSchema,
  permissions,
  requestExportSchema,
} from "./schema.js";
import { exportState, feeReport, replayExport, requestExport } from "./service.js";

export async function feeReportRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = { roles: [...permissions.viewFeeReports] };
  const path = "/v1/owner/fee-reports";
  api.addHook("onRequest", async (_req, reply) => {
    reply.header("Cache-Control", "private, no-store");
  });
  api.get(
    path,
    {
      config,
      schema: { querystring: feeReportQuerySchema, response: { 200: feeReportSchema } },
    },
    (req) =>
      req.withSchool((tx) => feeReport(tx, req.query), {
        timeoutMs: 30_000,
        operation: "fees.report",
        isolationLevel: "RepeatableRead",
      }),
  );
  api.post(
    `${path}/exports`,
    {
      config: { ...config, allowReadOnlyExport: true },
      schema: {
        body: requestExportSchema,
        querystring: emptyQuerySchema,
        response: { 200: exportStateSchema, 202: exportStateSchema },
      },
    },
    async (req, reply) => {
      try {
        const { created, result } = await req.withSchool((tx) =>
          requestExport(tx, req.body, actor(req.session)),
        );
        return reply.code(created ? 202 : 200).send(result);
      } catch (error) {
        if (!isClientRequestConflict(error)) throw error;
        const prior = await req.withSchool((tx) => replayExport(tx, req.body, actor(req.session)));
        if (!prior) throw error;
        return reply.code(200).send(prior);
      }
    },
  );
  api.get(
    `${path}/exports/:id`,
    {
      config,
      schema: {
        params: ownerIdSchema,
        querystring: emptyQuerySchema,
        response: { 200: exportStateSchema },
      },
    },
    (req) => req.withSchool((tx) => exportState(tx, req.params.id, actor(req.session).at)),
  );
  api.get(
    `${path}/exports/:id/download`,
    {
      config,
      schema: {
        params: ownerIdSchema,
        querystring: emptyQuerySchema,
        response: { 200: exportDownloadSchema },
      },
    },
    (req) => downloadExport(req, req.params.id),
  );
}
