import {
  collectionsSchema,
  downloadSchema,
  ownerIdSchema,
  paymentPageSchema,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { onlineManager, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useState, useSyncExternalStore } from "react";
import { useAuth } from "../../auth/context";
import { openReceipt } from "../../owner/receipt-file";
import { useAction } from "../../ui/forms";
import { ApiError } from "../client";
import { useOwner } from "./owner";
import { retryRead } from "./trainer";

const isOnline = () => onlineManager.isOnline();
export const useOnline = () => useSyncExternalStore(onlineManager.subscribe, isOnline, isOnline);
export const useCollections = () => useOwner("collections", collectionsSchema);

export function usePayments(enrollmentId: string) {
  const { sessions } = useAuth();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return useInfiniteQuery({
    queryKey: ["owner", "payments", sessions.identity, enrollmentId],
    enabled: focused,
    initialPageParam: null as string | null,
    retry: retryRead,
    queryFn: async ({ signal, pageParam }) => {
      if (!ownerIdSchema.safeParse({ id: enrollmentId }).success)
        throw new ApiError(400, "INVALID_INPUT", "Invalid enrollment.");
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      const url = `/v1/owner/enrollments/${enrollmentId}/payments?limit=25${cursor}`;
      return paymentPageSchema.parse(await sessions.request(url, { signal }));
    },
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: ({ state }) => {
      if (!focused || state.error) return false;
      const pending = state.data?.pages.some((page) =>
        page.items.some((item) =>
          item.files.some((file) => file.renderStatus === "pending" && !file.missingInputs),
        ),
      );
      // Refetching an infinite query re-reads every loaded page.
      return pending ? Math.min(30_000, 4000 * (state.data?.pages.length ?? 1)) : false;
    },
    refetchIntervalInBackground: false,
  });
}

// An uncertain write stays in this form. Only an explicit retry can submit it again.
export function useFinancialWrite<Input extends object, Result>(
  path: string,
  response: { parse: (input: unknown) => Result },
  readOnly: boolean,
  onConfirmed: (result: Result) => void,
  onRejected?: (error: ApiError) => void,
) {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  const action = useAction();
  const online = useOnline();
  const [frozen, freeze] = useState<Input>();
  function submit(build: () => Input | Promise<Input>) {
    return action.run(async () => {
      if (readOnly) throw new Error("This school is read-only.");
      const input = frozen ?? (await build());
      if (!isOnline()) throw new Error("Reconnect before saving.");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20_000);
      let result: Result;
      try {
        result = response.parse(
          await sessions.request(`/v1/owner/${path}`, {
            method: "POST",
            body: input,
            signal: controller.signal,
          }),
        );
      } catch (error) {
        if (!(error instanceof ApiError) || error.status === 408 || error.status >= 500) {
          freeze(() => input);
          throw new Error("The server did not confirm the save. Check your connection and retry.");
        }
        if (error.status === 400 || error.status === 409) freeze(undefined);
        onRejected?.(error);
        if ([403, 404, 409].includes(error.status))
          void cache.invalidateQueries({ queryKey: ["owner"] });
        throw error;
      } finally {
        clearTimeout(timeout);
      }
      freeze(undefined);
      onConfirmed(result);
      // Cached lists, slots, Home and balances can refresh after the form closes.
      void cache.invalidateQueries({ queryKey: ["owner"] });
      void cache.invalidateQueries({ queryKey: ["school-profile"] });
    });
  }
  return {
    pending: action.pending,
    disabled: readOnly || action.pending || !online,
    error: action.error,
    frozen,
    submit,
    retry: frozen ? () => submit(() => frozen) : undefined,
  };
}

// A signed URL and PDF bytes never enter the query cache.
export function useReceiptDownload() {
  const { sessions } = useAuth();
  const action = useAction();
  const online = useOnline();
  function download(fileId: string) {
    return action.run(async () => {
      const identity = sessions.identity;
      const active = () => sessions.identity === identity && sessions.state.next === "signed_in";
      const path = `/v1/owner/receipt-files/${encodeURIComponent(fileId)}/download`;
      for (let attempt = 0; attempt < 2; attempt++) {
        const file = downloadSchema.parse(await sessions.request(path));
        if (!active()) return;
        if (file.kind === "s3" && Date.parse(file.expiresAt) <= now().getTime()) continue;
        try {
          return await openReceipt(file, active);
        } catch {
          // Native SDK errors can contain private file names or signed URLs.
          throw new Error("Could not open the PDF. Try again.");
        }
      }
      throw new Error("Receipt link expired. Try downloading again.");
    });
  }
  return { download, disabled: !online || action.pending, error: action.error };
}
