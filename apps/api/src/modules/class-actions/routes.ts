import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  actionResultSchema,
  changeSchema,
  changeSlotsSchema,
  ownerIdSchema as params,
  permissions,
  emptyQuerySchema as querystring,
  slotSearchSchema,
  sourceSchema,
} from "./schema.js";
import { availableChanges, saveChange } from "./service.js";

export async function classActionRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const response = { 200: actionResultSchema };
  api.post(
    "/v1/trainer/sessions/:id/absent",
    {
      config: { roles: [...permissions.trainerSchedule] },
      schema: { params, querystring, body: sourceSchema, response },
    },
    (req) =>
      req.withSchool((tx) =>
        saveChange(tx, req.params.id, { ...req.body, action: "absent" }, req.session, now),
      ),
  );
  for (const role of permissions.classActions) {
    const config = { roles: [role] },
      path = `/v1/${role}/sessions/:id`;
    api.get(
      `${path}/free-slots`,
      {
        config,
        schema: { params, querystring: slotSearchSchema, response: { 200: changeSlotsSchema } },
      },
      (req) =>
        req.withSchool((tx) => availableChanges(tx, req.params.id, req.query, req.session, now)),
    );
    api.post(
      `${path}/reschedule`,
      { config, schema: { params, querystring, body: changeSchema, response } },
      (req) => req.withSchool((tx) => saveChange(tx, req.params.id, req.body, req.session, now)),
    );
  }
}
