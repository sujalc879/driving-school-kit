import {
  adminMessagesSchema,
  adminTemplatesSchema,
  auditPageSchema,
  failedJobsSchema,
  type JobQueue,
  type MessageFilter,
  schoolDetailSchema,
  startSupportSchema,
  supportViewSchema,
} from "@ds/shared/contract";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useAuth } from "../../auth/context";
import { retryRead } from "./trainer";

type Decoder<T> = { parse: (input: unknown) => T };
const prefix = "/v1/admin/";

function useAdmin<T>(path: string, schema: Decoder<T>, enabled = true) {
  const { sessions } = useAuth();
  return useQuery({
    queryKey: ["admin", path],
    enabled,
    retry: retryRead,
    queryFn: async ({ signal }) => schema.parse(await sessions.request(prefix + path, { signal })),
  });
}
type Rows<T> = { items: T[]; nextCursor: string | null };
type Filters = Record<string, string | undefined>;
/** A long list, 25 rows at a time. Another filter starts again from the newest row. */
function useAdminRows<T>(path: string, filters: Filters, schema: Decoder<Rows<T>>) {
  const { sessions } = useAuth();
  const query = new URLSearchParams({ limit: "25" });
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  return useInfiniteQuery<Rows<T>, Error, T[], readonly string[], string | null>({
    queryKey: ["admin", path, query.toString()],
    retry: retryRead,
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    queryFn: async ({ pageParam, signal }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      return schema.parse(await sessions.request(`${prefix}${path}?${query}${cursor}`, { signal }));
    },
    select: (result) => result.pages.flatMap((page) => page.items),
  });
}

export const useSchoolDetail = (id?: string) =>
  useAdmin(`schools/${encodeURIComponent(id ?? "")}`, schoolDetailSchema, !!id);
export const useAdminMessages = (filters: { schoolId?: string; show?: MessageFilter }) =>
  useAdminRows("messages", filters, adminMessagesSchema);
type AuditFilters = {
  schoolId?: string;
  actorId?: string;
  entity?: string;
  entityId?: string;
};
export const useAudit = (filters: AuditFilters) => useAdminRows("audit", filters, auditPageSchema);
export const useFailedJobs = (queue: JobQueue, page: number) =>
  useAdmin(`jobs?queue=${queue}&page=${page}`, failedJobsSchema);
export const useTemplates = () => useAdmin("templates", adminTemplatesSchema);

/** Open a school's own screens. The server records the reason and refuses every change. */
export function useStartSupport(schoolId: string) {
  const { sessions } = useAuth();
  return async (input: { reason: string }) => {
    const view = supportViewSchema.parse(
      await sessions.request(`${prefix}schools/${encodeURIComponent(schoolId)}/support`, {
        method: "POST",
        body: startSupportSchema.parse(input),
      }),
    );
    sessions.enterSupport(view);
  };
}
