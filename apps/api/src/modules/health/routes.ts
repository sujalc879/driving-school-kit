import { createDatabaseHealthProbe } from "@ds/db";
import { healthResponseSchema, serviceUnavailableResponseSchema } from "@ds/shared/contract";
import { SERVICE_UNAVAILABLE } from "@ds/shared/errors";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { Redis } from "ioredis";

interface HealthOptions {
  databaseUrl: string;
  redisUrl: string;
}

export async function healthRoutes(app: FastifyInstance, { databaseUrl, redisUrl }: HealthOptions) {
  const database = createDatabaseHealthProbe(databaseUrl);
  const redis = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: 1_000,
    commandTimeout: 1_500,
    maxRetriesPerRequest: 1,
    autoResendUnfulfilledCommands: false,
  });
  redis.on("error", () => {
    /* The probe below reports its own failure. */
  });

  app.addHook("onClose", async () => {
    redis.disconnect();
    await database.close();
  });

  app.withTypeProvider<ZodTypeProvider>().get(
    "/health",
    {
      schema: { response: { 200: healthResponseSchema, 503: serviceUnavailableResponseSchema } },
    },
    async (_request, reply) => {
      try {
        await Promise.all([database.check(), redis.ping()]);
      } catch (error) {
        app.monitor.warn("unhealthy", {}, error);
        return reply.code(503).send({
          error: { code: SERVICE_UNAVAILABLE, message: "Service unavailable", details: {} },
        });
      }
      return reply.code(200).send({ status: "ok" });
    },
  );
}
