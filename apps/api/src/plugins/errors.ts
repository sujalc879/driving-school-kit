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
import type { FastifyInstance } from "fastify";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const databaseStatus = {
  [NOT_FOUND]: 404,
  [FORBIDDEN]: 403,
  [ALREADY_EXISTS]: 409,
  [SLOT_TAKEN]: 409,
  [TIMEOUT]: 503,
};

export function installErrors(app: FastifyInstance) {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply
        .code(error.status)
        .send({ error: { code: error.code, message: error.message, details: {} } });
    }
    const mapped = mapDatabaseError(error);
    if (mapped)
      return reply
        .code(databaseStatus[mapped.code])
        .send({ error: { code: mapped.code, message: mapped.message, details: {} } });
    if (
      error instanceof Error &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      return reply
        .code(error.statusCode)
        .send({ error: { code: INVALID_INPUT, message: "Invalid request", details: {} } });
    }
    return reply
      .code(500)
      .send({ error: { code: INTERNAL_ERROR, message: "Unexpected server error", details: {} } });
  });
}
