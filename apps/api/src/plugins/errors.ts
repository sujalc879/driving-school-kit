import { mapDatabaseError } from "@ds/db";
import {
  ALREADY_EXISTS,
  type ErrorCode,
  FORBIDDEN,
  INTERNAL_ERROR,
  INVALID_INPUT,
  NOT_FOUND,
  SLOT_TAKEN,
  TIMEOUT,
} from "@ds/shared/errors";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { aboutRequest } from "./request-log.js";

export class AppError extends Error {
  /** Give the cause of a 5xx, so that the log can say what went wrong. Clients never see it. */
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const databaseStatus = {
  [NOT_FOUND]: 404,
  [FORBIDDEN]: 403,
  [ALREADY_EXISTS]: 409,
  [SLOT_TAKEN]: 409,
  [TIMEOUT]: 503,
};

function answer(
  request: FastifyRequest,
  reply: FastifyReply,
  { status, code, message }: { status: number; code: ErrorCode; message: string },
  error: unknown,
) {
  request.failure = code;
  // A refusal by row security or a slow transaction is a bug of ours, never the client's.
  const ours = error !== null || status >= 500;
  if (ours)
    request.server.monitor.error(
      "request_failed",
      { ...aboutRequest(request), status, code },
      error ?? undefined,
    );
  return reply.code(status).send({ error: { code, message, details: {} } });
}

export function installErrors(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError)
      return answer(request, reply, error, error.status >= 500 ? (error.cause ?? error) : null);
    const mapped = mapDatabaseError(error);
    if (mapped) {
      const bug = mapped.code === FORBIDDEN || mapped.code === TIMEOUT;
      const { code, message } = mapped;
      return answer(
        request,
        reply,
        { status: databaseStatus[code], code, message },
        bug ? error : null,
      );
    }
    if (
      error instanceof Error &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      const { statusCode: status } = error;
      return answer(
        request,
        reply,
        { status, code: INVALID_INPUT, message: "Invalid request" },
        null,
      );
    }
    return answer(
      request,
      reply,
      { status: 500, code: INTERNAL_ERROR, message: "Unexpected server error" },
      error,
    );
  });
}
