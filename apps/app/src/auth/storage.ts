import type { Platform } from "@ds/shared/contract";
import * as SecureStore from "expo-secure-store";
import type { CredentialStore } from "./session";

export const realmStorageKey = "ds.auth.realm";
const refreshStorageKey = "ds.auth.refresh";

export function credentialStore(platform: Platform): CredentialStore {
  if (platform === "web") {
    return {
      async read() {
        return localStorage.getItem(realmStorageKey);
      },
      async write(value) {
        if (value) localStorage.setItem(realmStorageKey, value);
        else localStorage.removeItem(realmStorageKey);
      },
      async lock(operation) {
        if (!navigator.locks) throw new Error("Open the app over HTTPS or localhost to sign in.");
        return await navigator.locks.request("ds.auth.cookie", operation);
      },
    };
  }
  let previous = Promise.resolve();
  return {
    read: () => SecureStore.getItemAsync(refreshStorageKey),
    write: (value) =>
      value
        ? SecureStore.setItemAsync(refreshStorageKey, value)
        : SecureStore.deleteItemAsync(refreshStorageKey),
    lock(operation) {
      const current = previous.then(operation);
      previous = current.then(
        () => {},
        () => {},
      );
      return current;
    },
  };
}
