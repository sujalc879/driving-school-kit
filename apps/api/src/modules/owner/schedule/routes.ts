import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { config } from "../common.js";
import { scheduleQuerySchema, scheduleSchema, slotQuerySchema, slotsSchema } from "./schema.js";
import { availability, schedule } from "./service.js";
export async function scheduleRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  api.get(
    "/v1/owner/schedule",
    { config, schema: { querystring: scheduleQuerySchema, response: { 200: scheduleSchema } } },
    (req) => req.withSchool((tx) => schedule(tx, req.query)),
  );
  api.get(
    "/v1/owner/free-slots",
    { config, schema: { querystring: slotQuerySchema, response: { 200: slotsSchema } } },
    (req) => req.withSchool((tx) => availability(tx, req.query, now())),
  );
}
