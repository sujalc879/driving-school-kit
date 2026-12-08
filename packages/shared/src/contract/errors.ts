import { z } from "zod";
import { NOT_FOUND, SERVICE_UNAVAILABLE } from "../errors.ts";

function errorResponse<Code extends string>(code: Code) {
  return z.object({
    error: z.object({
      code: z.literal(code),
      message: z.string(),
      details: z.strictObject({}),
    }),
  });
}

export const notFoundResponseSchema = errorResponse(NOT_FOUND);
export const serviceUnavailableResponseSchema = errorResponse(SERVICE_UNAVAILABLE);
