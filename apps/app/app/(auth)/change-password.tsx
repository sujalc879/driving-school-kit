import { changePasswordSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { Redirect, useRouter } from "expo-router";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useAuth } from "../../src/auth/context";
import { destination } from "../../src/auth/routing";
import { Button, Field, Notice, Page, styles, useAction } from "../../src/ui/forms";

export default function ChangePassword() {
  const { sessions, state } = useAuth();
  const router = useRouter();
  const action = useAction();
  const forced = state.next === "change_password";
  const { handleSubmit, control } = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: forced
      ? { ticket: state.ticket, newPassword: "" }
      : { currentPassword: "", newPassword: "" },
  });
  if (!forced && state.next !== "signed_in") return <Redirect href={destination(state)} />;
  return (
    <Page title="Change password">
      <View style={styles.card}>
        {forced ? (
          <Text style={styles.text}>Replace your temporary password to continue.</Text>
        ) : (
          <Field
            label="Current password"
            name="currentPassword"
            control={control}
            autoComplete="current-password"
            secureTextEntry
          />
        )}
        <Field
          label="New password (at least 12 characters)"
          name="newPassword"
          control={control}
          secureTextEntry
          autoComplete="new-password"
        />
        <Notice message={action.error} />
        <Button
          label="Save password"
          disabled={action.pending}
          onPress={handleSubmit((body) =>
            action.run(async () => {
              await sessions.changePassword(body);
              router.replace(destination(sessions.state));
            }),
          )}
        />
        <Button
          label={forced ? "Back to sign in" : "Cancel"}
          secondary
          disabled={action.pending}
          onPress={() => {
            if (forced) sessions.cancelChallenge();
            else router.replace(destination(state));
          }}
        />
      </View>
    </Page>
  );
}
