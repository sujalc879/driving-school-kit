import { APP_UPDATE_REQUIRED } from "@ds/shared/errors";
import { SettingError } from "@ds/shared/settings";
import { meetsMinimumVersion, releaseVersion } from "@ds/shared/version";
import type { FastifyInstance } from "fastify";
import { AppError } from "./errors.js";
import { isSignedWebhook } from "./signed-webhook.js";

export function installAppVersion(app: FastifyInstance, minimum: string) {
  if (!releaseVersion.test(minimum)) throw new SettingError("MIN_APP_VERSION");
  app.addHook("onRequest", async (request) => {
    if (request.method === "OPTIONS" || !request.routeOptions.url?.startsWith("/v1/")) return;
    if (isSignedWebhook(request)) return;
    const version = request.headers["x-app-version"];
    if (typeof version !== "string" || !meetsMinimumVersion(version, minimum)) {
      throw new AppError(426, APP_UPDATE_REQUIRED, "Please update");
    }
  });
}
