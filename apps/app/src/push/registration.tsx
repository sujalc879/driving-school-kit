import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/context";
import { pushDevice } from "./device";
import { pushScreen } from "./screen";
import { usePush } from "./use-push";

/** Keep this phone registered while someone is signed in, and open what they tap. */
export function PushRegistration() {
  const { state } = useAuth();
  const { role, refresh } = usePush();
  const cache = useQueryClient();
  const router = useRouter();
  const [group] = useSegments();
  const [tapped, setTapped] = useState<{ data: unknown } | null>(null);
  const [renewals, setRenewals] = useState(0);
  const signedOut = state.next === "signed_out";

  useEffect(() => {
    if (!pushDevice.supported) return;
    let stop: (() => void) | undefined;
    let ended = false;
    void pushDevice
      .listen({
        // The lists on screen are out of date now.
        received: () => {
          for (const key of ["owner", "trainer"]) void cache.invalidateQueries({ queryKey: [key] });
        },
        opened: (data) => setTapped({ data }),
        renewed: () => setRenewals((count) => count + 1),
      })
      .then((remove) => {
        if (ended) remove();
        else stop = remove;
      })
      .catch(() => {});
    return () => {
      ended = true;
      stop?.();
    };
  }, [cache]);

  useEffect(() => {
    if (renewals) void refresh();
  }, [renewals, refresh]);

  useEffect(() => {
    // The next person who signs in here decides for themselves.
    if (signedOut && pushDevice.supported) void pushDevice.saveChoice(null).catch(() => {});
  }, [signedOut]);

  // Wait until the person's own screens are open. Sign-in would replace an earlier step.
  const ready = role !== null && group === `(${role})`;
  useEffect(() => {
    if (!tapped || !ready) return;
    setTapped(null);
    void cache.invalidateQueries({ queryKey: [role] });
    router.push(pushScreen(tapped.data, role));
  }, [tapped, ready, role, router, cache]);
  return null;
}
