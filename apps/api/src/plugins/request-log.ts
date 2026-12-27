import { randomUUID } from "node:crypto";
import type { LogFields, Monitor } from "@ds/integrations/monitoring";
import type { SessionIdentity } from "@ds/shared/contract";
import type { FastifyInstance, FastifyRequest } from "fastify";

declare module "fastify" {
  interface FastifyInstance {
    monitor: Monitor;
  }
  interface FastifyRequest {
    /** The code of the error that this request was answered with. */
    failure: string | null;
  }
}

/** Give each request a number of our own. A number from outside could hold anything. */
export const genReqId = () => randomUUID();

/**
 * What a log line may say about a request. The address itself never appears, because a search
 * holds what someone typed. Its pattern and the record's ID say enough.
 */
export function aboutRequest(request: FastifyRequest): LogFields {
  // Set only after the sign-in was checked.
  const session = request.session as SessionIdentity | undefined;
  const { id } = Object(request.params) as { id?: string };
  return {
    requestId: request.id,
    method: request.method,
    route: request.routeOptions.url,
    ...(id ? { recordId: id } : {}),
    ...(session ? { schoolId: session.schoolId, userId: session.userId, role: session.role } : {}),
    ...(request.supportView ? { support: true } : {}),
    ip: request.ip,
  };
}

/** Write one line for each answered request. */
export function installRequestLog(app: FastifyInstance, monitor: Monitor) {
  app.decorate("monitor", monitor);
  app.decorateRequest("failure", null);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Request-Id", request.id);
  });
  app.addHook("onResponse", async (request, reply) => {
    const { statusCode: status } = reply;
    // Docker asks for the health every few seconds.
    if (request.routeOptions.url === "/health" && status === 200) return;
    monitor.info("request", {
      ...aboutRequest(request),
      status,
      ms: Math.round(reply.elapsedTime),
      ...(request.failure ? { code: request.failure } : {}),
    });
  });
}
