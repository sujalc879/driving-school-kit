import type { Platform } from "@ds/shared/contract";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type ApiRequest = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  accessToken?: string;
  signal?: AbortSignal;
};

export type RequestApi = (path: string, request?: ApiRequest) => Promise<unknown>;

export function createApi(platform: Platform, baseUrl: string, version: string): RequestApi {
  return async (path, { method = "GET", body, accessToken, signal } = {}) => {
    const response = await fetch(new URL(path, baseUrl).toString(), {
      method,
      credentials: platform === "web" ? "include" : "omit",
      headers: {
        "X-App-Version": version,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    if (response.status === 204) return;
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = data?.error;
      throw new ApiError(
        response.status,
        typeof error?.code === "string" ? error.code : "UNKNOWN",
        typeof error?.message === "string" ? error.message : "Request failed. Try again.",
      );
    }
    return data;
  };
}

/** Every browser and phone has its own words for a lost connection. */
export function lostConnection(error: unknown) {
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

export function errorMessage(error: unknown): string {
  if (lostConnection(error)) return "Connection unavailable. Check your connection and try again.";
  // A mistake in the app has a technical text that helps nobody.
  const readable =
    error instanceof ApiError || (error instanceof Error && error.constructor === Error);
  return readable ? error.message : "Something went wrong. Try again.";
}
