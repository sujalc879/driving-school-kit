import {
  attentionSchema,
  type Checklist,
  checklistSchema,
  myStudentsSchema,
  todaySchema,
} from "@ds/shared/contract";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useAuth } from "../../auth/context";
import { screenRole } from "../../auth/routing";
import { ApiError } from "../client";

export function retryRead(attempt: number, error: Error) {
  return attempt < 3 && (!(error instanceof ApiError) || error.status >= 500);
}

export function useClassroom() {
  const { sessions, state } = useAuth();
  const role = screenRole(state);
  if (role !== "owner" && role !== "trainer") throw Error("School sign-in required");
  return {
    sessions,
    role,
    prefix: `/v1/${role}/`,
    key: [role, "classroom", sessions.identity] as const,
  };
}

type Page = { items: unknown[]; nextCursor: string | null };
function usePages<T extends Page>(path: string, schema: { parse: (input: unknown) => T }) {
  const { sessions, prefix, key } = useClassroom();
  const query = useInfiniteQuery({
    queryKey: [...key, path],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      return schema.parse(await sessions.request(`${prefix}${path}?limit=25${cursor}`, { signal }));
    },
    getNextPageParam: (page) => page.nextCursor,
    retry: retryRead,
  });
  return {
    ...query,
    first: query.data?.pages[0],
    data: query.data?.pages.flatMap<T["items"][number]>((page) => page.items),
  };
}
export const useToday = () => usePages("today", todaySchema);
export const useStudents = () => usePages("students", myStudentsSchema);
export const useAttention = () => usePages("schedule/needs-attention", attentionSchema);

export type TimedChecklist = Checklist & { deadlines: Record<string, number> };

export function undoDeadline(
  sampled: number,
  serverNow: string,
  undoUntil: string,
  prior = Infinity,
) {
  // Never extend a tick after a refetch, even with a frozen development clock.
  return Math.min(prior, sampled + (Date.parse(undoUntil) - Date.parse(serverNow)));
}

export function useChecklist(id: string) {
  const { key, prefix, sessions } = useClassroom();
  return useQuery({
    queryKey: [...key, "checklist", id],
    retry: retryRead,
    queryFn: async ({ signal, client, queryKey }): Promise<TimedChecklist> => {
      const sampled = performance.now();
      const checklist = checklistSchema.parse(
        await sessions.request(`${prefix}enrollments/${encodeURIComponent(id)}/checklist`, {
          signal,
        }),
      );
      const previous = client.getQueryData<TimedChecklist>(queryKey)?.deadlines;
      const deadlines: Record<string, number> = {};
      for (const { undo } of checklist.lessons) {
        if (undo)
          deadlines[undo.tickId] = undoDeadline(
            sampled,
            checklist.serverNow,
            undo.undoUntil,
            previous?.[undo.tickId],
          );
      }
      return { ...checklist, deadlines };
    },
  });
}
