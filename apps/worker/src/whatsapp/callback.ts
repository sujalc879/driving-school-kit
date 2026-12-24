import type { WhatsappCallback } from "@ds/db";
import { callbackEventSchema, openWhatsapp } from "@ds/integrations/whatsapp";

/** Open one stored event. */
export function readCallback(row: Pick<WhatsappCallback, "id" | "schoolId" | "payloadEnc">) {
  if (!row.payloadEnc) throw Error("Missing callback payload");
  const payload = openWhatsapp(row.payloadEnc, row.schoolId, "callback", row.id);
  return callbackEventSchema.parse(JSON.parse(payload));
}
