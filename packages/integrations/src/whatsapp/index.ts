import { whatsappDriverName } from "./config.js";
import { FakeWhatsapp, fakeWebhook } from "./fake.js";
import { MetaWhatsapp } from "./meta.js";
import type { WhatsappDriver } from "./types.js";

export { type WhatsappServer, whatsappDriverName, whatsappServer } from "./config.js";
export { openWhatsapp, sealWhatsapp, whatsappDigest } from "./crypto.js";
export { verifyWhatsappSignature, whatsappSignature } from "./signature.js";
export {
  ownerConfirmation,
  templateDefinitions,
  templateValues,
  templateVersion,
} from "./templates.js";
export {
  type Health,
  type ProviderAccount,
  type SendInput,
  type WhatsappDriver,
  WhatsappError,
} from "./types.js";
export {
  type CallbackBatch,
  type CallbackEvent,
  callbackEventSchema,
  callbackKey,
  webhookBatches,
} from "./webhook.js";
export { FakeWhatsapp, fakeWebhook, MetaWhatsapp };

export function whatsappDriver(env = process.env): WhatsappDriver {
  if (whatsappDriverName(env) === "fake") return new FakeWhatsapp();
  return new MetaWhatsapp({
    appId: env.META_APP_ID,
    appSecret: env.META_APP_SECRET,
    graphVersion: env.META_GRAPH_VERSION,
  });
}
