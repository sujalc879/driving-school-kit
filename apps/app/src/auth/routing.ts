import type { Role } from "@ds/shared/contract";
import type { SessionState } from "./session";

const home = {
  admin: "/(admin)/schools",
  owner: "/(owner)/home",
  trainer: "/(trainer)/today",
} as const satisfies Record<Role, string>;

/** Whose screens this session shows. In a support view they are the school's, not the admin's. */
export function screenRole(state: SessionState) {
  if (state.next !== "signed_in") return undefined;
  return state.support ? "owner" : state.role;
}
export function destination(state: SessionState) {
  switch (state.next) {
    case "enrol_totp":
    case "verify_totp":
      return "/(auth)/totp";
    case "change_password":
      return "/(auth)/change-password";
    case "signed_in":
      return home[screenRole(state) ?? state.role];
    default:
      return "/(auth)/login";
  }
}
// The mobile app opens this page in a browser that may be signed out. A fixed keyword,
// never an address, says where to continue after sign-in.
const handoff = "whatsapp";
const whatsappPage = "/(owner)/settings/whatsapp";
export function signInFrom(state: SessionState, path: string) {
  if (state.next !== "signed_out" || path !== "/settings/whatsapp") return destination(state);
  return { pathname: "/(auth)/login", params: { next: handoff } } as const;
}
export function continueTo(state: SessionState, next?: string) {
  const owner = state.next === "signed_in" && state.role === "owner";
  return owner && next === handoff ? whatsappPage : destination(state);
}
export function canOpenRole(state: SessionState, role: Role) {
  return screenRole(state) === role;
}
