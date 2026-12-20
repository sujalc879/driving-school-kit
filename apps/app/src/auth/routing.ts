import type { Role } from "@ds/shared/contract";
import type { SessionState } from "./session";

const home = {
  admin: "/(admin)/schools",
  owner: "/(owner)/home",
  trainer: "/(trainer)/today",
} as const satisfies Record<Role, string>;

export function destination(state: SessionState) {
  switch (state.next) {
    case "enrol_totp":
    case "verify_totp":
      return "/(auth)/totp";
    case "change_password":
      return "/(auth)/change-password";
    case "signed_in":
      return home[state.role];
    default:
      return "/(auth)/login";
  }
}
export function canOpenRole(state: SessionState, role: Role) {
  return state.next === "signed_in" && state.role === role;
}
