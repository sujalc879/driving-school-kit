import {
  acceptedSchema,
  type Challenge,
  challengeSchema,
  type MessagePage,
  type MessageView,
  messagePageSchema,
  receiptStatusesSchema,
  type WhatsappState,
  whatsappStateSchema,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useIsFocused } from "expo-router";
import { useState } from "react";
import { useAuth } from "../../auth/context";
import { useAction } from "../../ui/forms";
import { ApiError } from "../client";
import { useOnline } from "./payments";
import { retryRead } from "./trainer";

const base = "/v1/owner/whatsapp";
const settling = (message: MessageView | null) =>
  message?.status === "queued" || message?.status === "sent";
/** Look again soon at first, then less, and stop. The owner can always refresh. */
const pause = (updates: number) => (updates > 20 ? false : Math.min(30_000, 3000 * updates));

export function useWhatsapp(testing = false) {
  const { sessions } = useAuth();
  return useQuery<WhatsappState>({
    queryKey: ["owner", "whatsapp", sessions.identity],
    enabled: useIsFocused(),
    retry: retryRead,
    queryFn: async ({ signal }) =>
      whatsappStateSchema.parse(await sessions.request(base, { signal })),
    refetchInterval: ({ state: { data, error, dataUpdateCount } }) => {
      if (error || !data) return false;
      // The phrase ends by itself after ten minutes, so this stays short.
      if (testing) return 4000;
      const busy =
        data.status === "connecting" || data.reason === "setup_in_progress" || data.test === "sent";
      return busy ? Math.min(15_000, 2000 * Math.max(1, dataUpdateCount)) : false;
    },
    refetchIntervalInBackground: false,
  });
}

function useMessages(path: string, name: string, enabled = true) {
  const { sessions } = useAuth();
  const focused = useIsFocused();
  return useInfiniteQuery<
    MessagePage,
    Error,
    InfiniteData<MessagePage>,
    readonly unknown[],
    string | null
  >({
    queryKey: ["owner", "whatsapp", name, sessions.identity, path],
    enabled: enabled && focused,
    retry: retryRead,
    initialPageParam: null,
    queryFn: async ({ signal, pageParam }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      return messagePageSchema.parse(
        await sessions.request(`/v1/owner/${path}?limit=25${cursor}`, { signal }),
      );
    },
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: ({ state: { data, error, dataUpdateCount } }) =>
      !error && data?.pages[0]?.items.some(settling) ? pause(dataUpdateCount) : false,
    refetchIntervalInBackground: false,
  });
}
export const useMessageHistory = (studentId: string) =>
  useMessages(`students/${encodeURIComponent(studentId)}/messages`, "history");
export const useMessageFailures = (enabled: boolean) =>
  useMessages("whatsapp/failures", "failures", enabled);

/** The latest message for every payment on screen, in as few requests as possible. */
export function useReceiptStatuses(paymentIds: string[]) {
  const { sessions } = useAuth();
  const focused = useIsFocused();
  return useQuery<Map<string, MessageView | null>>({
    queryKey: ["owner", "whatsapp", "receipts", sessions.identity, paymentIds],
    enabled: focused && paymentIds.length > 0,
    retry: retryRead,
    // Keep what is on screen while another page of payments loads, within one session.
    placeholderData: (data, previous) =>
      previous?.queryKey[3] === sessions.identity ? data : undefined,
    queryFn: async ({ signal }) => {
      const messages = new Map<string, MessageView | null>();
      for (let i = 0; i < paymentIds.length; i += 100) {
        const ids = paymentIds.slice(i, i + 100).join(",");
        const { items } = receiptStatusesSchema.parse(
          await sessions.request(`${base}/receipts?paymentIds=${ids}`, { signal }),
        );
        for (const { paymentId, message } of items) messages.set(paymentId, message);
      }
      return messages;
    },
    refetchInterval: ({ state: { data, error, dataUpdateCount } }) =>
      !error && data && [...data.values()].some(settling) ? pause(dataUpdateCount) : false,
    refetchIntervalInBackground: false,
  });
}

/** The request may have been saved even though no usable answer arrived. */
export const unconfirmed = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 408 || error.status >= 500;

/**
 * Send one owner request that may be repeated safely. After a lost answer the next press
 * uses the same request ID, so the server returns the first result.
 */
export function useRepeatable() {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  const action = useAction();
  const online = useOnline();
  const [requestId, setRequestId] = useState<string>();
  function send<T>(
    path: string,
    schema: { parse: (input: unknown) => T },
    onDone: (result: T) => void = () => {},
  ) {
    return action.run(async () => {
      const identity = sessions.identity;
      const clientRequestId = requestId ?? randomUUID();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      try {
        const result = schema.parse(
          await sessions.request(path, {
            method: "POST",
            body: { clientRequestId },
            signal: controller.signal,
          }),
        );
        setRequestId(undefined);
        if (sessions.identity === identity) onDone(result);
      } catch (error) {
        setRequestId(unconfirmed(error) ? clientRequestId : undefined);
        if (unconfirmed(error)) throw new Error("The server did not confirm this. Try again.");
        throw error;
      } finally {
        clearTimeout(timer);
        void cache.invalidateQueries({ queryKey: ["owner", "whatsapp"] });
      }
    });
  }
  return {
    send,
    /** The last answer was lost, so the next press repeats the same request. */
    unanswered: !!requestId,
    disabled: action.pending || !online,
    pending: action.pending,
    error: action.error,
  };
}

export function useResendMessage(id: string) {
  const { send, ...rest } = useRepeatable();
  return { ...rest, resend: () => send(`/v1/owner/messages/${id}/resend`, acceptedSchema) };
}

/** The phrase stays in memory only. It disappears when it ends or the owner leaves. */
export function useOwnerTest() {
  const { send, ...rest } = useRepeatable();
  const [challenge, setChallenge] = useState<Challenge>();
  const active =
    challenge && Date.parse(challenge.expiresAt) > now().getTime() ? challenge : undefined;
  return {
    ...rest,
    challenge: active,
    start: () => send(`${base}/test`, challengeSchema, setChallenge),
    clear: () => setChallenge(undefined),
  };
}
