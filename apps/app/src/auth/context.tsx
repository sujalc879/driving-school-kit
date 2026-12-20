import { useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform } from "react-native";
import appConfig from "../../app.json";
import { createApi } from "../api/client";
import { Sessions } from "./session";
import { credentialStore, realmStorageKey } from "./storage";

const SessionContext = createContext<Sessions | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [sessions] = useState(() => {
    const platform = Platform.OS;
    if (platform !== "web" && platform !== "ios" && platform !== "android")
      throw new Error("Unsupported platform");
    const baseUrl = process.env.EXPO_PUBLIC_API_URL;
    const version = Constants.expoConfig?.version ?? appConfig.expo.version;
    if (!baseUrl || !version) throw new Error("The API URL and app version must be configured.");
    return new Sessions(
      platform,
      createApi(platform, baseUrl, version),
      credentialStore(platform),
      () => queryClient.clear(),
    );
  });
  useEffect(() => {
    void sessions.restore();
    if (sessions.platform !== "web") return;
    const synchronize = (event: StorageEvent) => {
      if (event.key === realmStorageKey || event.key === null) void sessions.restore();
    };
    window.addEventListener("storage", synchronize);
    return () => window.removeEventListener("storage", synchronize);
  }, [sessions]);
  return <SessionContext.Provider value={sessions}>{children}</SessionContext.Provider>;
}

export function useAuth() {
  const sessions = useContext(SessionContext);
  if (!sessions) throw new Error("AuthProvider is required");
  const state = useSyncExternalStore(sessions.subscribe, sessions.snapshot, sessions.snapshot);
  return { sessions, state };
}
