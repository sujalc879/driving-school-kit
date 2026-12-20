import { useRouter } from "expo-router";
import { Button } from "../ui/forms";
import { SignOut } from "./guards";

export function AccountActions() {
  const router = useRouter();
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
