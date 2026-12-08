import { notFoundResponseSchema } from "@ds/shared/contract";
import { NOT_FOUND } from "@ds/shared/errors";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { z } from "zod";
import { healthRoutes } from "./modules/health/routes.js";

const settingsSchema = z.object({
  databaseUrl: z.url({ protocol: /^postgres(?:ql)?$/ }),
  redisUrl: z.url({ protocol: /^rediss?$/ }),
  appUrl: z.url({ protocol: /^https?$/ }),
});

const routeNotFound = notFoundResponseSchema.parse({
  error: { code: NOT_FOUND, message: "Route not found", details: {} },
});

export function buildApp() {
  const settings = settingsSchema.parse({
    databaseUrl:
      process.env.NODE_ENV === "test" ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL,
    appUrl: process.env.APP_URL ?? "http://localhost:8081",
  });

  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(routeNotFound));
  app.register(cors, { origin: new URL(settings.appUrl).origin });
  app.register(healthRoutes, settings);
  return app;
}
