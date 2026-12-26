import type { Tx } from "./client.js";

/**
 * Forget a phone's push token, whichever school or person had it. Call this just before
 * saving the token for the person who signed in on that phone. The unique token can sit in
 * a school that RLS hides, so a narrow database function removes it. It reports nothing.
 */
export async function releaseDeviceToken(tx: Tx, expoPushToken: string): Promise<void> {
  await tx.$executeRaw`SELECT public.device_token_release(${expoPushToken})`;
}
