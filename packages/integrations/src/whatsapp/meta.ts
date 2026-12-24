import { normalizeIndianPhone } from "@ds/shared/phone";
import { z } from "zod";
import { catalog } from "./catalog.js";
import { Graph, graphId, tokenSchema } from "./graph.js";
import { messageBody } from "./templates.js";
import {
  type Health,
  type ProviderAccount,
  type SendInput,
  type WhatsappDriver,
  WhatsappError,
} from "./types.js";

const accountSchema = z.strictObject({
  token: tokenSchema,
  wabaId: graphId,
  phoneNumberId: graphId,
});
const success = z.object({ success: z.literal(true) });
const phones = z.object({
  data: z.array(
    z.object({
      id: graphId,
      verified_name: z.string().min(1).max(512).optional(),
      display_phone_number: z.string().max(40),
      is_on_biz_app: z.boolean().optional(),
      quality_rating: z.enum(["GREEN", "YELLOW", "RED", "UNKNOWN"]).optional(),
      status: z.string().optional(),
    }),
  ),
});
function validate(account: ProviderAccount) {
  if (!accountSchema.safeParse(account).success) throw new WhatsappError("invalid_account");
}

// RESEARCH_NOTES §§1.1–1.5. Only use tokens issued to this app for this
// school's WABA. Coexistence numbers must skip new-number registration.
export class MetaWhatsapp implements WhatsappDriver {
  readonly name = "meta";
  readonly #graph: Graph;
  constructor(config: unknown, transport: typeof fetch = fetch) {
    if (process.env.NODE_ENV === "test" && transport === fetch)
      throw Error("Inject a test transport");
    this.#graph = new Graph(config, transport);
  }

  async exchange(code: string) {
    if (!z.string().min(1).max(4096).safeParse(code).success)
      throw new WhatsappError("invalid_code");
    return this.#graph.exchange(code);
  }

  private async number(account: ProviderAccount) {
    validate(account);
    const { token, wabaId, phoneNumberId } = account;
    const result = await this.#graph.request(`${wabaId}/phone_numbers`, phones, {
      token,
      query: {
        fields: "id,display_phone_number,verified_name,is_on_biz_app,status,quality_rating",
        limit: "100",
      },
    });
    const phone = result.data.find((p) => p.id === phoneNumberId);
    if (!phone) throw new WhatsappError("phone_mismatch");
    return phone;
  }

  async verify(account: ProviderAccount) {
    validate(account);
    const { data } = await this.#graph.debug(account.token);
    const scopes = ["whatsapp_business_management", "whatsapp_business_messaging"];
    if (
      !data.is_valid ||
      data.app_id !== this.#graph.appId ||
      !scopes.every((scope) =>
        data.granular_scopes.some(
          (s) => s.scope === scope && s.target_ids?.includes(account.wabaId),
        ),
      )
    )
      throw new WhatsappError("invalid_grant");
    const phone = await this.number(account);
    if (!phone.verified_name || phone.is_on_biz_app === undefined)
      throw new WhatsappError("number_unverified");
    try {
      return {
        displayName: phone.verified_name,
        displayPhone: normalizeIndianPhone(phone.display_phone_number),
        coexistence: phone.is_on_biz_app,
      };
    } catch {
      throw new WhatsappError("invalid_phone");
    }
  }

  async subscribe(account: ProviderAccount) {
    validate(account);
    await this.#graph.request(`${account.wabaId}/subscribed_apps`, success, {
      token: account.token,
      body: {},
    });
  }

  async register(account: ProviderAccount, pin: string) {
    validate(account);
    if (!/^\d{6}$/.test(pin)) throw new WhatsappError("invalid_pin");
    await this.#graph.request(`${account.phoneNumberId}/register`, success, {
      token: account.token,
      body: { messaging_product: "whatsapp", pin },
    });
  }

  async ensureTemplates(account: ProviderAccount) {
    validate(account);
    return catalog(this.#graph, account, true);
  }

  async health(account: ProviderAccount): Promise<Health> {
    const phone = await this.number(account);
    const funding = await this.#graph.request(
      account.wabaId,
      z.object({ id: graphId, primary_funding_id: graphId.nullish() }),
      {
        token: account.token,
        query: { fields: "id,primary_funding_id" },
      },
    );
    if (funding.id !== account.wabaId) throw new WhatsappError("account_mismatch");
    const id = funding.primary_funding_id;
    return {
      quality: phone.quality_rating ?? null,
      numberReady: phone.status === "CONNECTED",
      billing: id === undefined ? "unknown" : id === null || id === "0" ? "missing" : "confirmed",
      templates: await catalog(this.#graph, account, false),
    };
  }

  async send(account: ProviderAccount, input: SendInput) {
    validate(account);
    const result = await this.#graph.request(
      `${account.phoneNumberId}/messages`,
      z.object({
        messages: z.tuple([z.object({ id: z.string().min(1).max(512) })]),
      }),
      { token: account.token, body: messageBody(input), send: true },
    );
    return { waMessageId: result.messages[0].id };
  }
}
