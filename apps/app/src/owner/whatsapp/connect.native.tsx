import type { WhatsappState } from "@ds/shared/contract";
import { useQueryClient } from "@tanstack/react-query";
import { openBrowserAsync } from "expo-web-browser";
import { Text, View } from "react-native";
import { useOnline } from "../../api/hooks/payments";
import { Button, Notice, styles, useAction } from "../../ui/forms";

/** Meta's sign-up needs a browser. Open the web page without any credential in its address. */
export function Connect({ state }: { state: WhatsappState; onSubmitted?: () => void }) {
  const cache = useQueryClient();
  const action = useAction();
  const online = useOnline();
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Connect WhatsApp for {state.schoolName}</Text>
      <Text style={styles.text}>
        This step opens in your browser. Sign in there if asked, finish the steps and come back.
      </Text>
      <Notice message={action.error} />
      <Button
        label="Continue in browser"
        disabled={state.readOnly || !online || action.pending}
        onPress={() =>
          action.run(async () => {
            // The state schema allows only this page, on HTTPS or this computer.
            await openBrowserAsync(state.webUrl).catch(() => {
              throw new Error("No browser could be opened on this device.");
            });
            // iOS resolves when the browser closes. Android refreshes when the app is active again.
            await cache.invalidateQueries({ queryKey: ["owner", "whatsapp"] });
          })
        }
      />
    </View>
  );
}
