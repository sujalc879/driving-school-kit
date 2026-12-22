import { permissions } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { config as owner } from "../owner/common.js";
import {
  attentionSchema,
  checklistSchema,
  emptyQuerySchema as empty,
  generationSchema,
  listSchema,
  myStudentsSchema,
  ownerIdSchema as params,
  todaySchema,
} from "./schema.js";
import { listAttention, myStudents, readChecklist, readToday, regenerate } from "./service.js";
export async function trainerRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const config = { roles: [...permissions.trainerSchedule] };
  api.get(
    "/v1/trainer/today",
    { config, schema: { querystring: listSchema, response: { 200: todaySchema } } },
    (req) =>
      req.withSchool(async (tx) =>
        todaySchema.parse(await readToday(tx, req.query, req.session, now)),
      ),
  );
  api.get(
    "/v1/trainer/students",
    { config, schema: { querystring: listSchema, response: { 200: myStudentsSchema } } },
    (req) => req.withSchool((tx) => myStudents(tx, req.query, req.session, now)),
  );
  for (const role of permissions.classActions) {
    api.get(
      `/v1/${role}/enrollments/:id/checklist`,
      {
        config: { roles: [role] },
        schema: { params, querystring: empty, response: { 200: checklistSchema } },
      },
      (req) =>
        req.withSchool(async (tx) =>
          checklistSchema.parse(await readChecklist(tx, req.params.id, req.session, now)),
        ),
    );
  }
  api.get(
    "/v1/owner/schedule/needs-attention",
    { config: owner, schema: { querystring: listSchema, response: { 200: attentionSchema } } },
    (req) =>
      req.withSchool(async (tx) =>
        attentionSchema.parse(await listAttention(tx, req.query, req.session, now)),
      ),
  );
  api.post(
    "/v1/owner/enrollments/:id/regenerate",
    {
      config: owner,
      schema: { params, querystring: empty, body: empty, response: { 200: generationSchema } },
    },
    (req) => req.withSchool((tx) => regenerate(tx, req.params.id, req.session, now)),
  );
}
