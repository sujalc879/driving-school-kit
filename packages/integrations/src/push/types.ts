import type { PushKind } from "@ds/shared/contract";

/** One phone to reach. `id` names our own row, so results never have to repeat the token. */
export type PushDevice = { id: string; token: string };
export type PushMessage = {
  eventId: string;
  kind: PushKind;
  title: string;
  body: string;
  devices: PushDevice[];
};
export type PushOutcome = { deviceId: string } & ({ ticket: string } | { error: string });
export type PushReceipt = { delivered: true } | { delivered: false; error: string };

export interface PushDriver {
  readonly name: "fake" | "expo";
  /** Hand one message to each phone. The outcomes keep the order of `devices`. */
  send(message: PushMessage): Promise<PushOutcome[]>;
  /** What became of earlier tickets. A ticket that has no answer yet is missing. */
  receipts(tickets: string[]): Promise<Map<string, PushReceipt>>;
}

/** This phone will never get another push, so forget its token. */
export const deadPhone = "DeviceNotRegistered";

/**
 * The whole request failed. The code is safe to store and log. Expo's own text isn't,
 * because it can quote a phone's token.
 */
export class PushError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(`Push failed: ${code}`);
  }
}
