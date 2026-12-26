import { pushChannel } from "@ds/shared/contract";
import { Expo, type ExpoPushErrorReceipt } from "expo-server-sdk";
import {
  type PushDriver,
  PushError,
  type PushMessage,
  type PushOutcome,
  type PushReceipt,
} from "./types.js";

type Options = { accessToken?: string; retryMinTimeout?: number; timeoutMs?: number };

/** Accept only a plain code. Expo's messages can quote a phone's token. */
const plain = (value: unknown) =>
  typeof value === "string" && /^[A-Za-z0-9_]{1,64}$/.test(value) ? value : null;
const refusal = ({ details }: ExpoPushErrorReceipt) => plain(details?.error) ?? "expo_error";

function failure(error: unknown) {
  if (error instanceof PushError) return error;
  const { statusCode, code } = (error ?? {}) as { statusCode?: unknown; code?: unknown };
  if (typeof statusCode !== "number") return new PushError("expo_unreachable", true);
  // Only a clear refusal is final. Expo asks for a retry on 429 and 5xx, and a success
  // that can't be read says nothing.
  const refused = statusCode >= 400 && statusCode < 500;
  const retryable = !refused || statusCode === 408 || statusCode === 429;
  return new PushError(plain(code) ?? `expo_${statusCode}`, retryable);
}

/** The Expo push service, which hands each push to Google or Apple. ADR-007. */
export class ExpoPush implements PushDriver {
  readonly name = "expo";
  private readonly expo: Expo;
  private readonly timeoutMs: number;

  constructor({ timeoutMs = 10_000, ...options }: Options = {}) {
    this.expo = new Expo(options);
    this.timeoutMs = timeoutMs;
  }

  /** The Expo package has no time limit of its own. */
  private async ask<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new PushError("expo_timeout", true)), this.timeoutMs);
    });
    try {
      return await Promise.race([work, late]);
    } catch (error) {
      throw failure(error);
    } finally {
      clearTimeout(timer);
    }
  }

  async send({ eventId, kind, title, body, devices }: PushMessage): Promise<PushOutcome[]> {
    const tickets = await this.ask(
      this.expo.sendPushNotificationsAsync(
        devices.map(({ token }) => ({
          to: token,
          title,
          body,
          data: { kind },
          channelId: pushChannel,
          sound: "default",
          priority: "high",
          // Yesterday's change is no longer news.
          ttl: 86_400,
          // If a push has to be sent again, the phone replaces the first one.
          collapseId: eventId,
          tag: eventId,
        })),
      ),
    );
    return devices.map(({ id: deviceId }, i) => {
      const ticket = tickets[i];
      if (!ticket) return { deviceId, error: "expo_error" };
      return ticket.status === "ok"
        ? { deviceId, ticket: ticket.id }
        : { deviceId, error: refusal(ticket) };
    });
  }

  async receipts(tickets: string[]) {
    const answers = new Map<string, PushReceipt>();
    for (const ids of this.expo.chunkPushNotificationReceiptIds(tickets)) {
      const found = await this.ask(this.expo.getPushNotificationReceiptsAsync(ids));
      for (const id of ids) {
        const receipt = found[id];
        if (receipt)
          answers.set(
            id,
            receipt.status === "ok"
              ? { delivered: true }
              : { delivered: false, error: refusal(receipt) },
          );
      }
    }
    return answers;
  }
}
