import {
  type ExportState,
  exportDownloadSchema,
  exportStateSchema,
  type FeeReport,
  type Format,
  feeReportSchema,
  type Period,
  type RequestExport,
  requestExportSchema,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import {
  focusManager,
  type InfiniteData,
  onlineManager,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useIsFocused } from "expo-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/context";
import { openExport } from "../../owner/receipt-file";
import { useAction } from "../../ui/forms";
import { ApiError } from "../client";
import { useOnline } from "./payments";
import { retryRead } from "./trainer";

const reports = "/v1/owner/fee-reports";
const exportsPath = `${reports}/exports`;
const matches = (a: Period, b: Period) => a.view === b.view && a.period === b.period;
class ChangedPage extends Error {}

// Backdated payments and voids can change earlier pages between two requests.
function consistentPages(data: InfiniteData<FeeReport, string | null>) {
  const first = data.pages[0];
  if (
    first &&
    data.pages.some(
      (page) => first.receiptCount !== page.receiptCount || first.voidCount !== page.voidCount,
    )
  )
    throw new ChangedPage();
  return data;
}

export function useFeeReport(selection: Period, status: "valid" | "void") {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  const { view, period } = selection;
  const identity = sessions.identity;
  const result = useInfiniteQuery({
    queryKey: ["owner", "fee-reports", identity, view, period, status],
    enabled: useIsFocused(),
    initialPageParam: null as string | null,
    queryFn: async ({ signal, pageParam }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      const path = `${reports}?view=${view}&period=${period}&status=${status}&limit=25${cursor}`;
      try {
        const page = feeReportSchema.parse(await sessions.request(path, { signal }));
        if (!matches(selection, page) || page.items.some((item) => item.status !== status))
          throw new Error("Unexpected report. Refresh to try again.");
        return page;
      } catch (error) {
        if (pageParam && error instanceof ApiError && error.status === 404) throw new ChangedPage();
        throw error;
      }
    },
    select: consistentPages,
    placeholderData: (data, previous) => {
      // Keep the summary during a tab change. Never reuse another session or period.
      const key = previous?.queryKey;
      return key?.[2] === identity && key[3] === view && key[4] === period ? data : undefined;
    },
    retry: (attempt, error) => !(error instanceof ChangedPage) && retryRead(attempt, error),
    getNextPageParam: (page) => page.nextCursor,
  });
  const changed = result.error instanceof ChangedPage;
  useEffect(() => {
    if (changed)
      void cache.resetQueries({
        queryKey: ["owner", "fee-reports", identity, view, period, status],
        exact: true,
      });
  }, [cache, changed, identity, view, period, status]);
  return result;
}

const exportKey = (identity: number, id: string | null) => ["owner", "fee-export", identity, id];

export function useExportState(id: string | null) {
  const { sessions } = useAuth();
  const focused = useIsFocused();
  const online = useOnline();
  return useQuery({
    queryKey: exportKey(sessions.identity, id),
    enabled: !!id && focused && online,
    queryFn: async ({ signal }) => {
      const value = exportStateSchema.parse(
        await sessions.request(`${exportsPath}/${id}`, { signal }),
      );
      if (id !== value.id) throw new Error("Unexpected export.");
      return value;
    },
    retry: retryRead,
    staleTime: 1000,
    refetchInterval: ({ state }) =>
      !state.error && state.data?.status === "pending"
        ? Math.min(15_000, 1000 * 2 ** Math.min(4, state.dataUpdateCount))
        : false,
    refetchIntervalInBackground: false,
  });
}

// This component is keyed by session and period. Stay mounted across receipt tab changes.
export function useReportExport(selection: Period) {
  const { sessions } = useAuth();
  const identity = sessions.identity;
  const focused = useIsFocused();
  const visible = useRef(false);
  useLayoutEffect(() => {
    visible.current = focused;
    return () => {
      visible.current = false;
    };
  }, [focused]);
  const current = () =>
    visible.current && sessions.identity === identity && sessions.state.next === "signed_in";
  const cache = useQueryClient();
  const action = useAction();
  const online = useOnline();
  const [request, setRequest] = useState<RequestExport>();
  const [last, setLast] = useState<ExportState>();
  const query = useExportState(last?.id ?? null);
  const state = query.data;
  const file =
    last &&
    state &&
    !query.error &&
    state.id === last.id &&
    matches(selection, state) &&
    last.format === state.format
      ? state
      : undefined;

  function create(format: Format) {
    return action.run(async () => {
      if (!current() || !onlineManager.isOnline()) return;
      const input =
        request ??
        requestExportSchema.parse({ ...selection, format, clientRequestId: randomUUID() });
      setLast(undefined);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      try {
        const result = exportStateSchema.parse(
          await sessions.request(exportsPath, {
            method: "POST",
            body: input,
            signal: controller.signal,
          }),
        );
        if (!current()) return;
        if (!matches(input, result) || result.format !== input.format)
          throw new Error("Unexpected export.");
        cache.setQueryData(exportKey(identity, result.id), result);
        setLast(result);
        setRequest(undefined);
      } catch (error) {
        if (error instanceof ApiError && error.status < 500 && error.status !== 408) {
          // A rate limit on a retry does not tell us whether the first POST committed.
          if (error.status !== 429) setRequest(undefined);
          throw error;
        }
        setRequest(input);
        throw new Error("Export unconfirmed. Reconnect and retry the same request.");
      } finally {
        clearTimeout(timer);
      }
    });
  }

  // Never put a signed URL or file contents in the query or mutation cache.
  function download() {
    return action.run(async () => {
      if (file?.status !== "ready" || !onlineManager.isOnline()) return;
      const active = () =>
        current() &&
        focusManager.isFocused() &&
        cache.getQueryData<ExportState>(exportKey(identity, file.id))?.status === "ready";
      for (let attempt = 0; attempt < 2 && active(); attempt++) {
        try {
          const response = await sessions.request(`${exportsPath}/${file.id}/download`);
          if (!active()) return;
          const data = exportDownloadSchema.parse(response);
          if (data.format !== file.format) throw new Error("Unexpected file format.");
          if (data.kind === "s3" && Date.parse(data.expiresAt) <= now().getTime()) continue;
          return await openExport(data, active);
        } catch (error) {
          if (!active()) return;
          if (error instanceof ApiError && error.status === 410) {
            cache.setQueryData(exportKey(identity, file.id), { ...file, status: "expired" });
            return;
          }
          // Native and validation errors can contain private file names or signed URLs.
          throw new Error("Could not open this report. Try again.");
        }
      }
      if (active()) throw new Error("Download link expired. Try again.");
    });
  }
  return {
    create,
    download,
    request,
    file,
    query,
    error: action.error,
    disabled: !online || action.pending,
  };
}
