import { z } from "zod";
import { graphId, graphVersionSchema, tokenSchema } from "./graph.js";

export function whatsappDriverName(env = process.env) {
  const name = z
    .enum(["fake", "meta"])
    .parse(env.WHATSAPP_DRIVER ?? (env.NODE_ENV === "production" ? undefined : "fake"));
  if (env.NODE_ENV === "test" && name !== "fake") throw Error("Use fake WhatsApp in tests");
  return name;
}

const liveSchema = z.object({
  appSecret: tokenSchema,
  verifyToken: tokenSchema,
  signup: z.object({ appId: graphId, configId: graphId, graphVersion: graphVersionSchema }),
});

/** What the API needs. The live driver refuses to start with a missing or invalid setting. */
export function whatsappServer(env = process.env) {
  const driver = whatsappDriverName(env);
  const settings = {
    appSecret: env.META_APP_SECRET || undefined,
    verifyToken: env.META_WEBHOOK_VERIFY_TOKEN || undefined,
  };
  // A simulation never shows a real app or configuration ID to the browser.
  if (driver === "fake")
    return { driver, ...settings, signup: { appId: "0", configId: "0", graphVersion: "v0.0" } };
  const live = liveSchema.safeParse({
    ...settings,
    signup: {
      appId: env.META_APP_ID,
      configId: env.META_ES_CONFIG_ID,
      graphVersion: env.META_GRAPH_VERSION,
    },
  });
  if (!live.success) throw Error("Invalid WhatsApp configuration");
  return { driver, ...live.data };
}
export type WhatsappServer = ReturnType<typeof whatsappServer>;
