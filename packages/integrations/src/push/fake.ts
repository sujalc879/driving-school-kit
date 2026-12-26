import type { PushDriver, PushMessage, PushOutcome, PushReceipt } from "./types.js";

/** Remembers pushes instead of sending them. Tests can plan what Expo would answer. */
export class FakePush implements PushDriver {
  readonly name = "fake";
  readonly records = new Map<string, PushMessage>();
  /** Codes to answer with, by token. */
  readonly refuse = new Map<string, string>();
  /** Codes to report later, by token. */
  readonly refuseLater = new Map<string, string>();
  /** Tickets that Expo doesn't know yet. */
  readonly unanswered = new Set<string>();
  private readonly tokens = new Map<string, string>();

  async send(message: PushMessage): Promise<PushOutcome[]> {
    this.records.set(message.eventId, message);
    return message.devices.map(({ id: deviceId, token }) => {
      const error = this.refuse.get(token);
      if (error) return { deviceId, error };
      const ticket = `fake-${message.eventId}-${deviceId}`;
      this.tokens.set(ticket, token);
      return { deviceId, ticket };
    });
  }

  async receipts(tickets: string[]) {
    const answers = new Map<string, PushReceipt>();
    for (const ticket of tickets) {
      if (this.unanswered.has(ticket)) continue;
      const error = this.refuseLater.get(this.tokens.get(ticket) ?? "");
      answers.set(ticket, error ? { delivered: false, error } : { delivered: true });
    }
    return answers;
  }
}
