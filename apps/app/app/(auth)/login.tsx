import { loginSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useForm } from "react-hook-form";
import { View } from "react-native";
import { useAuth } from "../../src/auth/context";
import { continueTo } from "../../src/auth/routing";
import { Button, Field, Notice, Page, styles, useAction } from "../../src/ui/forms";

export default function Login() {
  const { sessions, state } = useAuth();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const action = useAction();
  const { handleSubmit, control } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { platform: sessions.platform, login: "", password: "" },
  });
  if (state.next !== "signed_out") return <Redirect href={continueTo(state, next)} />;
  return (
    <Page title="Sign in">
      <View style={styles.card}>
        <Field
          label="Email or Indian phone number"
          control={control}
          name="login"
          autoComplete="username"
        />
        <Field
          label="Password"
          control={control}
          name="password"
          autoComplete="current-password"
          secureTextEntry
        />
        <Notice message={action.error} />
        <Button
          label="Sign in"
          disabled={action.pending}
          onPress={handleSubmit((body) => action.run(() => sessions.login(body)))}
        />
      </View>
    </Page>
  );
}
