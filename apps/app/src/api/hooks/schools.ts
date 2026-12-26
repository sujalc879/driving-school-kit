import {
  createSchoolResponseSchema,
  type createSchoolSchema,
  type SchoolProfile,
  schoolListSchema,
  schoolProfileSchema,
  schoolSummarySchema,
  type updateSchoolProfileSchema,
  type updateSchoolSchema,
} from "@ds/shared/contract";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../auth/context";
import { ApiError } from "../client";

function retryRead(failures: number, error: Error) {
  return failures < 3 && (!(error instanceof ApiError) || error.status >= 500);
}

export function useSchools() {
  const { sessions } = useAuth();
  return useInfiniteQuery({
    queryKey: ["schools"],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) =>
      schoolListSchema.parse(
        await sessions.request(
          `/v1/admin/schools${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
          { signal },
        ),
      ),
    getNextPageParam: (page) => page.nextCursor,
    retry: retryRead,
  });
}
export function useCreateSchool() {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (body: ReturnType<typeof createSchoolSchema.parse>) =>
      createSchoolResponseSchema.parse(
        await sessions.request("/v1/admin/schools", { method: "POST", body }),
      ),
    onSuccess: () => cache.invalidateQueries({ queryKey: ["schools"] }),
  });
}
export function useUpdateSchool(id: string) {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (body: ReturnType<typeof updateSchoolSchema.parse>) =>
      schoolSummarySchema.parse(
        await sessions.request(`/v1/admin/schools/${id}`, { method: "PATCH", body }),
      ),
    onSuccess: () =>
      Promise.all(
        [["schools"], ["admin"]].map((queryKey) => cache.invalidateQueries({ queryKey })),
      ),
  });
}
export function useSchoolProfile() {
  const { sessions } = useAuth();
  return useQuery({
    queryKey: ["school-profile"],
    retry: retryRead,
    queryFn: async ({ signal }) =>
      schoolProfileSchema.parse(await sessions.request("/v1/owner/school-profile", { signal })),
  });
}
export function useSaveProfile() {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (body: ReturnType<typeof updateSchoolProfileSchema.parse>) =>
      schoolProfileSchema.parse(
        await sessions.request("/v1/owner/school-profile", { method: "PATCH", body }),
      ),
    onSuccess: (profile: SchoolProfile) => cache.setQueryData(["school-profile"], profile),
  });
}
