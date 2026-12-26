import { permissions, supportParamsSchema } from "@ds/shared/contract";
import { SUPPORT_READ_ONLY, SUPPORT_VIEW_ENDED } from "@ds/shared/errors";
import { now } from "@ds/shared/time";
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from "fastify";
import { z } from "zod";
import { findOpenView } from "../modules/admin/support/service.js";
import { AppError } from "./errors.js";

declare module "fastify" {
  interface FastifyRequest {
    /** An admin is looking at this school. Its transactions can't write. */
    supportView: boolean;
  }
}

const owner = "/v1/owner/";
const prefix = "/v1/admin/support/:viewId";
const config = { roles: [...permissions.supportView] };

/** Runs after the admin's own sign-in was checked. The school comes from the audit entry. */
async function enter(req: FastifyRequest, reply: FastifyReply) {
  reply.header("Cache-Control", "private, no-store");
  const { data } = supportParamsSchema.safeParse({ viewId: Object(req.params).viewId });
  const schoolId = data && (await findOpenView(data.viewId, req.session, now()));
  if (!schoolId)
    throw new AppError(403, SUPPORT_VIEW_ENDED, "The support view ended. Open it again.");
  req.supportView = true;
  req.session = { ...req.session, schoolId, role: "owner" };
}

/** Every screen reads this flag to switch its buttons off. */
async function markReadOnly(_req: unknown, _reply: unknown, payload: unknown) {
  return typeof payload === "object" && payload !== null && "readOnly" in payload
    ? { ...payload, readOnly: true }
    : payload;
}

/**
 * Give the admin a read-only copy of each owner route that reads. Routes that write are
 * never copied, so there is nothing to call, and PostgreSQL refuses a write in case a
 * read route ever tries one. Install this before the owner routes are registered.
 */
export function installSupportView(app: FastifyInstance) {
  app.decorateRequest("supportView", false);
  app.addHook("onRoute", function (this: FastifyInstance, route: RouteOptions) {
    if (route.method !== "GET" || !route.url.startsWith(owner)) return;
    const params = (route.schema?.params ?? z.strictObject({})) as z.ZodObject;
    this.route({
      method: "GET",
      url: `${prefix}/owner/${route.url.slice(owner.length)}`,
      config,
      schema: { ...route.schema, params: params.extend(supportParamsSchema.shape) },
      onRequest: enter,
      preSerialization: markReadOnly,
      handler: route.handler,
    });
  });
  app.route({
    method: ["POST", "PUT", "PATCH", "DELETE"],
    url: `${prefix}/*`,
    config,
    handler: async () => {
      throw new AppError(403, SUPPORT_READ_ONLY, "The support view is read-only");
    },
  });
}
