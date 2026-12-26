import { useQuery, useQueryClient } from "@tanstack/react-query";
import { retryRead } from "../api/hooks/trainer";
import { useAuth } from "../auth/context";
import type { Sessions } from "../auth/session";
import { useAction } from "../ui/forms";
import { pushDevice } from "./device";

type PushState = {
  status: "on" | "off" | "blocked" | "unsupported";
  /** Offer notifications on the first screen, once. */
  offer: boolean;
};

/** Read this phone's state. If notifications are allowed, register it again quietly. */
async function sync(sessions: Sessions): Promise<PushState> {
  if (!pushDevice.supported) return { status: "unsupported", offer: false };
  const choice = await pushDevice.readChoice();
  const permission = await pushDevice.permission();
  if (permission === "blocked") return { status: "blocked", offer: false };
  if (permission !== "granted" || choice === "off") return { status: "off", offer: !choice };
  const expoPushToken = await pushDevice.token();
  await sessions.request("/v1/devices", { method: "POST", body: { expoPushToken } });
  return { status: "on", offer: false };
}

export function usePush() {
  const { sessions, state } = useAuth();
  const cache = useQueryClient();
  const action = useAction();
  const role = state.next === "signed_in" && state.role !== "admin" ? state.role : null;
  const queryKey = ["push", sessions.identity];
  const query = useQuery({
    queryKey,
    enabled: !!role,
    retry: retryRead,
    queryFn: () => sync(sessions),
    // Look again after a visit to the phone's settings. Otherwise once an hour is enough.
    staleTime: ({ state: { data } }) => (data?.status === "on" ? 3_600_000 : 0),
  });
  const show = (data: PushState) => cache.setQueryData<PushState>(queryKey, data);
  return {
    role,
    state: query.data,
    error: query.error,
    refresh: query.refetch,
    action,
    turnOn: () =>
      action.run(async () => {
        const permission = await pushDevice.ask();
        // Without permission don't ask again on the first screen. Settings still offers it.
        await pushDevice.saveChoice(permission === "granted" ? null : "later");
        await query.refetch({ throwOnError: true });
      }),
    later: () =>
      action.run(async () => {
        await pushDevice.saveChoice("later");
        show({ status: "off", offer: false });
      }),
    turnOff: () =>
      action.run(async () => {
        await sessions.request("/v1/devices", { method: "DELETE" });
        await pushDevice.saveChoice("off");
        show({ status: "off", offer: false });
      }),
  };
}
