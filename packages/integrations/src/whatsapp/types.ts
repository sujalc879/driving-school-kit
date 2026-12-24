import type { Template, TemplateName, WhatsappState } from "@ds/shared/contract";

export type ProviderAccount = { token: string; wabaId: string; phoneNumberId: string };
export type Health = Pick<WhatsappState, "quality" | "templates" | "billing"> & {
  numberReady: boolean;
};
export type SendInput = { to: string; correlationId: string } & (
  | {
      kind: "template";
      name: TemplateName;
      version: number;
      values: string[];
      documentUrl?: string;
    }
  | { kind: "owner_confirmation" }
);
export interface WhatsappDriver {
  readonly name: "fake" | "meta";
  exchange(code: string): Promise<string>;
  verify(
    account: ProviderAccount,
  ): Promise<{ displayName: string; displayPhone: string; coexistence: boolean }>;
  subscribe(account: ProviderAccount): Promise<void>;
  register(account: ProviderAccount, pin: string): Promise<void>;
  ensureTemplates(account: ProviderAccount): Promise<Template[]>;
  health(account: ProviderAccount): Promise<Health>;
  send(account: ProviderAccount, input: SendInput): Promise<{ waMessageId: string }>;
}
export class WhatsappError extends Error {
  constructor(
    readonly code: string,
    readonly retryable = false,
    readonly uncertain = false,
  ) {
    super("WhatsApp request failed");
  }
}
