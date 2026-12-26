import { z } from "zod";
import { ExpoPush } from "./expo.js";
import { FakePush } from "./fake.js";
import type { PushDriver } from "./types.js";

export { ExpoPush } from "./expo.js";
export { FakePush } from "./fake.js";
export {
  deadPhone,
  type PushDevice,
  type PushDriver,
  PushError,
  type PushMessage,
  type PushOutcome,
  type PushReceipt,
} from "./types.js";

export function pushDriver(env = process.env): PushDriver {
  const name = z
    .enum(["fake", "expo"])
    .parse(env.PUSH_DRIVER || (env.NODE_ENV === "production" ? undefined : "fake"));
  if (env.NODE_ENV === "test" && name !== "fake") throw Error("Use fake push in tests");
  if (name === "fake") return new FakePush();
  // Needed only if the Expo project demands an access token for every push.
  return new ExpoPush({ accessToken: env.EXPO_ACCESS_TOKEN || undefined });
}
