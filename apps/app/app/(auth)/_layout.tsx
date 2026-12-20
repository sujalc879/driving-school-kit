import { Slot } from "expo-router";
import { Ready } from "../../src/auth/guards";

export default function AuthLayout() {
  return (
    <Ready>
      <Slot />
    </Ready>
  );
}
