import { settingsSchema } from "@ds/shared/contract";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "../../auth/context";
import { useAction } from "../../ui/forms";
import { ApiError } from "../client";

type Decoder<T> = { parse: (input: unknown) => T };
const prefix = "/v1/owner/";
function retry(count: number, error: Error) {
  return count < 3 && (!(error instanceof ApiError) || error.status >= 500);
}
export function useOwner<T>(path: string, schema: Decoder<T>, enabled = true) {
  const { sessions } = useAuth();
  return useQuery({
    queryKey: ["owner", path],
    enabled,
    retry,
    queryFn: async ({ signal }) => schema.parse(await sessions.request(prefix + path, { signal })),
  });
}
export const useSettings = () => useOwner("settings", settingsSchema);
type Rows<T> = { items: T[]; nextCursor: string | null };
export function useRows<T>(path: string, schema: Decoder<Rows<T>>, enabled = true) {
  const { sessions } = useAuth();
  return useInfiniteQuery<Rows<T>, Error, T[], readonly string[], string | null>({
    queryKey: ["owner", path, "rows"],
    enabled,
    retry,
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    queryFn: async ({ pageParam, signal }) => {
      const separator = path.includes("?") ? "&" : "?";
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      return schema.parse(
        await sessions.request(`${prefix}${path}${separator}limit=25${cursor}`, { signal }),
      );
    },
    select: (result) => result.pages.flatMap((page) => page.items),
  });
}
export function useSearchTerm(value: string) {
  const [term, setTerm] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(value), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return term.trim();
}
export function useWrite() {
  const { sessions } = useAuth(),
    cache = useQueryClient(),
    action = useAction();
  async function send<T = void>(
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    result?: Decoder<T>,
  ) {
    const response = await sessions.request(prefix + path, { method, body });
    const value = result?.parse(response);
    await Promise.all([
      cache.invalidateQueries({
        queryKey: ["owner"],
        // A deleted detail or logo must not refetch while its screen is closing.
        predicate: (q) => method !== "DELETE" || q.queryKey[1] !== path,
      }),
      cache.invalidateQueries({ queryKey: ["school-profile"] }),
    ]);
    if (method === "DELETE") cache.removeQueries({ queryKey: ["owner", path], exact: true });
    return value;
  }
  return { ...action, send };
}
