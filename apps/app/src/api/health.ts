import { healthResponseSchema } from "@ds/shared/contract";

export const healthLabel = {
  pending: "Checking API…",
  success: "API: ok",
  error: "API: unavailable",
} as const;

export async function readHealth(signal?: AbortSignal) {
  const baseUrl = process.env.EXPO_PUBLIC_API_URL;
  if (!baseUrl) throw new Error("EXPO_PUBLIC_API_URL is required");
  const response = await fetch(new URL("/health", baseUrl).toString(), { signal });
  if (response.status !== 200) throw new Error("API unavailable");
  return healthResponseSchema.parse(await response.json());
}
