import type { WhatsappAccount } from "@ds/db";
import { openWhatsapp, type ProviderAccount } from "@ds/integrations/whatsapp";

/** Open the stored token for one provider call. Never log, store or return the result. */
export function credentials(
  account: Pick<
    WhatsappAccount,
    "schoolId" | "generationId" | "wabaId" | "phoneNumberId" | "businessTokenEnc"
  >,
): ProviderAccount {
  const { schoolId, generationId, wabaId, phoneNumberId, businessTokenEnc } = account;
  if (!generationId || !wabaId || !phoneNumberId || !businessTokenEnc)
    throw Error("WhatsApp account is not verified");
  const token = openWhatsapp(businessTokenEnc, schoolId, "token", generationId);
  return { token, wabaId, phoneNumberId };
}
