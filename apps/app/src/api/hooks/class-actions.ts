import {
  actionResultSchema,
  type Change,
  changeSchema,
  changeSlotsSchema,
  generationSchema,
  slotSearchSchema,
  sourceSchema,
  type Tick,
  tickResultSchema,
  tickSchema,
  undoResultSchema,
} from "@ds/shared/contract";
import { onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRef, useSyncExternalStore } from "react";
import { useAction } from "../../ui/forms";
import { ApiError } from "../client";
import { retryRead, type TimedChecklist, undoDeadline, useClassroom } from "./trainer";

export function useChangeSlots(id: string, mode: Change["action"], date: string) {
  const { key, prefix, sessions } = useClassroom();
  return useQuery({
    queryKey: [...key, "slots", id, mode, date],
    enabled: slotSearchSchema.safeParse({ mode, date }).success,
    retry: retryRead,
    queryFn: async ({ signal }) => {
      const q = new URLSearchParams(slotSearchSchema.parse({ mode, date }));
      return changeSlotsSchema.parse(
        await sessions.request(`${prefix}sessions/${id}/free-slots?${q}`, { signal }),
      );
    },
  });
}

const isOnline = () => onlineManager.isOnline();
export function useClassActions() {
  const cache = useQueryClient();
  const { prefix, sessions, role, key } = useClassroom();
  const action = useAction();
  const online = useSyncExternalStore(onlineManager.subscribe, isOnline, isOnline);
  const last = useRef<{ intent: string; id: string } | null>(null);
  // A lost reply may be retried. Editing the request starts a new operation.
  function requestId(intent: object) {
    const key = JSON.stringify(intent);
    if (last.current?.intent !== key) last.current = { intent: key, id: randomUUID() };
    return last.current.id;
  }
  async function write<T>(
    path: string,
    schema: { parse: (value: unknown) => T },
    body?: unknown,
    onSuccess?: (result: T) => void,
  ) {
    if (!isOnline()) throw new Error("You're offline. Reconnect before saving.");
    try {
      const data = await sessions.request(prefix + path, {
        method: body === undefined ? "DELETE" : "POST",
        body,
      });
      const result = schema.parse(data);
      last.current = null;
      onSuccess?.(result);
      await cache.invalidateQueries({ queryKey: [role] });
      return result;
    } catch (error) {
      if (error instanceof ApiError && [403, 404, 409].includes(error.status)) {
        last.current = null;
        await cache.invalidateQueries({ queryKey: [role] });
      }
      throw error;
    }
  }
  return {
    ...action,
    blocked: action.pending || !online,
    tick: (input: Omit<Tick, "clientRequestId">) => {
      const sampled = performance.now();
      return write(
        "ticks",
        tickResultSchema,
        tickSchema.parse({ ...input, clientRequestId: requestId(input) }),
        ({ tickId, undoUntil, serverNow }) => {
          cache.setQueryData<TimedChecklist>([...key, "checklist", input.enrollmentId], (data) => {
            if (!data) return;
            const deadline = undoDeadline(sampled, serverNow, undoUntil, data.deadlines[tickId]);
            return { ...data, deadlines: { ...data.deadlines, [tickId]: deadline } };
          });
        },
      );
    },
    undo: (id: string) => write(`ticks/${id}`, undoResultSchema),
    absent: (id: string, expectedStartsAt: string) =>
      write(
        `sessions/${id}/absent`,
        actionResultSchema,
        sourceSchema.parse({
          expectedStartsAt,
          clientRequestId: requestId({ id, expectedStartsAt }),
        }),
      ),
    change: (id: string, input: Change) =>
      write(`sessions/${id}/reschedule`, actionResultSchema, changeSchema.parse(input)),
    regenerate: (id: string) => write(`enrollments/${id}/regenerate`, generationSchema, {}),
  };
}
