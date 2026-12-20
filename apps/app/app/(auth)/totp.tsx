import { totpSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { Redirect } from "expo-router";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useAuth } from "../../src/auth/context";
import { destination } from "../../src/auth/routing";
import { Button, Field, Notice, Page, styles, useAction } from "../../src/ui/forms";

export default function Totp() {
  const { sessions, state } = useAuth();
  const action = useAction();
  const challenge =
    state.next === "enrol_totp" || state.next === "verify_totp" ? state.challenge : "";
  const { handleSubmit, control } = useForm({
    resolver: zodResolver(totpSchema),
    defaultValues: { code: "", challenge },
  });
  if (state.next !== "enrol_totp" && state.next !== "verify_totp")
    return <Redirect href={destination(state)} />;
  return (
    <Page title={state.next === "enrol_totp" ? "Set up your authenticator" : "Verify your sign-in"}>
      {state.next === "enrol_totp" && (
        <View style={styles.card}>
          <Text style={styles.text}>
            In your authenticator, add a time-based account using this setup key.
          </Text>
          <Text style={styles.label}>
            {state.issuer} · {state.account}
          </Text>
          <Text selectable style={styles.text}>
            {state.setupKey}
          </Text>
        </View>
      )}
      <View style={styles.card}>
        <Field
          label="Six-digit code"
          control={control}
          name="code"
          keyboardType="number-pad"
          maxLength={6}
          autoComplete="one-time-code"
        />
        <Notice message={action.error} />
        <Button
          label="Verify code"
          disabled={action.pending}
          onPress={handleSubmit((body) => action.run(() => sessions.totp(body)))}
        />
        <Button
          label="Back to sign in"
          secondary
          disabled={action.pending}
          onPress={() => sessions.cancelChallenge()}
        />
      </View>
    </Page>
  );
}
