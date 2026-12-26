import { withPlatform } from "@ds/db";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { JobReader } from "./reader.js";
import { failedJobsQuerySchema, failedJobsSchema, permissions } from "./schema.js";
import { failedJobs } from "./service.js";

export async function jobRoutes(app: FastifyInstance, { jobs }: { jobs: JobReader }) {
  app.addHook("onClose", () => jobs.close());
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/admin/jobs",
    {
      config: { roles: [...permissions.viewPlatform] },
      schema: { querystring: failedJobsQuerySchema, response: { 200: failedJobsSchema } },
    },
    (req) => failedJobs(jobs, req.query, withPlatform),
  );
}
