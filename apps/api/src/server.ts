import { type Monitor, monitor } from "@ds/integrations/monitoring";
import { whatsappServer } from "@ds/integrations/whatsapp";
import { notFoundResponseSchema } from "@ds/shared/contract";
import { NOT_FOUND } from "@ds/shared/errors";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { z } from "zod";
import { registerAdminAuthRoutes } from "./modules/admin/auth/routes.js";
import { bullJobs, type JobReader } from "./modules/admin/jobs/reader.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { classActionRoutes } from "./modules/class-actions/routes.js";
import { deviceRoutes } from "./modules/devices/routes.js";
import { healthRoutes } from "./modules/health/routes.js";
import { admissionsRoutes } from "./modules/owner/admissions/routes.js";
import { coursesRoutes } from "./modules/owner/courses/routes.js";
import { feeReportRoutes } from "./modules/owner/fee-reports/routes.js";
import { holidaysRoutes } from "./modules/owner/holidays/routes.js";
import { paymentRoutes } from "./modules/owner/payments/routes.js";
import { scheduleRoutes } from "./modules/owner/schedule/routes.js";
import { ownerSchoolProfileRoutes } from "./modules/owner/school-profile/routes.js";
import { settingsRoutes } from "./modules/owner/settings/routes.js";
import { studentsRoutes } from "./modules/owner/students/routes.js";
import { trainersRoutes } from "./modules/owner/trainers/routes.js";
import { whatsappRoutes } from "./modules/owner/whatsapp/routes.js";
import { tickRoutes } from "./modules/ticks/routes.js";
import { trainerRoutes } from "./modules/trainer/routes.js";
import { type Publish, publisher } from "./plugins/after-commit.js";
import { installAppVersion } from "./plugins/app-version.js";
import { installAuth } from "./plugins/auth.js";
import { recordEndpoints } from "./plugins/endpoints.js";
import { installErrors } from "./plugins/errors.js";
import { genReqId, installRequestLog } from "./plugins/request-log.js";
import { installSchoolContext } from "./plugins/school-context.js";
import { installSupportView } from "./plugins/support-view.js";
import { whatsappWebhook } from "./webhooks/whatsapp.js";

const settingsSchema = z.object({
  databaseUrl: z.url({ protocol: /^postgres(?:ql)?$/ }),
  redisUrl: z.url({ protocol: /^rediss?$/ }),
  appUrl: z.url({ protocol: /^https?$/ }),
});

const routeNotFound = notFoundResponseSchema.parse({
  error: { code: NOT_FOUND, message: "Route not found", details: {} },
});

type AppOptions = { publish?: Publish; jobs?: JobReader; monitor?: Monitor };

export function buildApp(options: AppOptions = {}) {
  const settings = settingsSchema.parse({
    databaseUrl:
      process.env.NODE_ENV === "test" ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL,
    appUrl: process.env.APP_URL ?? "http://localhost:8081",
  });

  const whatsapp = whatsappServer();

  const app = Fastify({ genReqId });
  recordEndpoints(app);
  installRequestLog(app, options.monitor ?? monitor("api"));
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(routeNotFound));
  app.register(cors, {
    origin: new URL(settings.appUrl).origin,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization", "X-App-Version"],
  });
  app.register(cookie);
  installErrors(app);
  installAppVersion(app, process.env.MIN_APP_VERSION ?? "0.0.0");
  installAuth(app);
  const publish = options.publish ?? publisher(app);
  installSchoolContext(app, publish);
  installSupportView(app);
  app.register(whatsappWebhook, { publish, whatsapp });
  app.register(registerAuthRoutes);
  app.register(registerAdminAuthRoutes);
  app.register(adminRoutes, { whatsapp, jobs: options.jobs ?? bullJobs() });
  app.register(deviceRoutes);
  app.register(ownerSchoolProfileRoutes);
  app.register(admissionsRoutes);
  app.register(paymentRoutes);
  app.register(feeReportRoutes);
  app.register(studentsRoutes);
  app.register(holidaysRoutes);
  app.register(scheduleRoutes);
  app.register(classActionRoutes);
  app.register(tickRoutes);
  app.register(trainerRoutes);
  app.register(trainersRoutes);
  app.register(coursesRoutes);
  app.register(settingsRoutes);
  app.register(whatsappRoutes, {
    whatsapp,
    webUrl: `${new URL(settings.appUrl).origin}/settings/whatsapp`,
  });
  app.register(healthRoutes, settings);
  return app;
}
