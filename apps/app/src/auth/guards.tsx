import type { Role } from "@ds/shared/contract";
import { Redirect, Slot, usePathname } from "expo-router";
import type { PropsWithChildren } from "react";
import { Text } from "react-native";
import { Button, Notice, Page, styles, useAction } from "../ui/forms";
import { useAuth } from "./context";
import { canOpenRole, signInFrom } from "./routing";

export function RoleGuard({ requiredRole }: { requiredRole: Role }) {
  const { sessions, state } = useAuth();
  const path = usePathname();
  if (requiredRole === "admin" && sessions.platform !== "web")
    return (
      <Page title="Use the web">
        <Text style={styles.text}>Open the admin app in your web browser.</Text>
      </Page>
    );
  return canOpenRole(state, requiredRole) ? <Slot /> : <Redirect href={signInFrom(state, path)} />;
}
export function Ready({ children }: PropsWithChildren) {
  const { state, sessions } = useAuth();
  if (state.next === "restoring") return <Page title="Signing in…" />;
  if (state.next === "restore_failed")
    return (
      <Page title="Sign in">
        <Notice message={state.message} />
        <Button label="Retry" onPress={() => void sessions.restore()} />
      </Page>
    );
  if (state.next === "update_required")
    return (
      <Page title="Please update">
        <Text style={styles.text}>Update the app to continue.</Text>
      </Page>
    );
  return children;
}
export function SignOut() {
  const { sessions } = useAuth();
  const action = useAction();
  return (
    <>
      <Button
        label="Sign out"
        secondary
        disabled={action.pending}
        onPress={() => void action.run(() => sessions.logout())}
      />
      <Notice message={action.error} />
    </>
  );
}
