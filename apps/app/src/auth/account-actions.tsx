import { useRouter } from "expo-router";
import { Button } from "../ui/forms";
import { useAuth } from "./context";
import { SignOut } from "./guards";

export function AccountActions() {
  const router = useRouter();
  const { state } = useAuth();
  // These would act on the admin's own account, not on the school's.
  if (state.next === "signed_in" && state.support) return null;
  return (
    <>
      <Button
        secondary
        label="Change password"
        onPress={() => router.push("/(auth)/change-password")}
      />
      <SignOut />
    </>
  );
}
