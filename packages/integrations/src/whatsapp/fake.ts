import { randomUUID } from "node:crypto";
import { messageBody, templateDefinitions } from "./templates.js";
import {
  type Health,
  type ProviderAccount,
  type SendInput,
  type WhatsappDriver,
  WhatsappError,
} from "./types.js";

export class FakeWhatsapp implements WhatsappDriver {
  readonly name = "fake";
  readonly calls: string[] = [];
  readonly sent: SendInput[] = [];
  failNext?: WhatsappError;
  identity?: Awaited<ReturnType<WhatsappDriver["verify"]>>;
  currentHealth: Health = {
    numberReady: true,
    quality: "GREEN",
    billing: "confirmed",
    templates: templateDefinitions.map(({ name, language, version }) => ({
      name,
      language,
      version,
      status: "approved",
      reason: null,
    })),
  };

  private record(method: keyof WhatsappDriver) {
    this.calls.push(method);
    if (this.failNext) {
      const failure = this.failNext;
      this.failNext = undefined;
      throw failure;
    }
  }

  async exchange(code: string) {
    this.record("exchange");
    return (code.startsWith("new-") ? "new-" : "coexistence-") + randomUUID();
  }

  async verify(account: ProviderAccount) {
    this.record("verify");
    return (
      this.identity ?? {
        displayName: "Demo Driving School",
        displayPhone: "+919999900000",
        coexistence: !account.token.startsWith("new-"),
      }
    );
  }

  async subscribe(_account: ProviderAccount) {
    this.record("subscribe");
  }
  async register(_account: ProviderAccount, _pin: string) {
    this.record("register");
  }

  async ensureTemplates(_account: ProviderAccount) {
    this.record("ensureTemplates");
    return structuredClone(this.currentHealth.templates);
  }

  async health(_account: ProviderAccount) {
    this.record("health");
    return structuredClone(this.currentHealth);
  }

  async send(_account: ProviderAccount, input: SendInput) {
    messageBody(input);
    this.record("send");
    const saved = structuredClone(input);
    // Don't retain any real signed URL when exercising mocked S3.
    if (saved.kind === "template" && saved.documentUrl)
      saved.documentUrl = "https://example.invalid/receipt.pdf";
    this.sent.push(saved);
    return { waMessageId: `wamid.fake.${input.correlationId}` };
  }

  status(index: number, status: "sent" | "delivered" | "read" | "failed") {
    const row = this.sent[index];
    if (!row) throw new WhatsappError("unknown_fake_message");
    return {
      id: `wamid.fake.${row.correlationId}`,
      biz_opaque_callback_data: row.correlationId,
      status,
    };
  }
}

const seconds = (at: Date) => String(Math.floor(+at / 1000));

/** Meta-shaped webhook parts for tests and local simulation. Never real traffic. */
export const fakeWebhook = {
  message(
    at: Date,
    from: { phone?: string; userId?: string },
    text: string,
    id: string = randomUUID(),
  ) {
    return {
      id: `wamid.in.${id}`,
      timestamp: seconds(at),
      type: "text",
      from: from.phone?.slice(1),
      from_user_id: from.userId,
      text: { body: text },
    };
  },
  status(at: Date, status: object) {
    return { timestamp: seconds(at), ...status };
  },
  envelope(
    account: { wabaId: string | null; phoneNumberId: string | null },
    value: { messages?: object[]; statuses?: object[]; contacts?: object[] },
    field = "messages",
  ) {
    const metadata = {
      display_phone_number: "919999900000",
      phone_number_id: account.phoneNumberId,
    };
    return {
      id: account.wabaId,
      changes: [{ field, value: { messaging_product: "whatsapp", metadata, ...value } }],
    };
  },
  body(...entry: object[]) {
    return JSON.stringify({ object: "whatsapp_business_account", entry });
  },
};
