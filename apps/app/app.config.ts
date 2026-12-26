import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * app.json holds what every build shares. The identifiers of one real build come from the
 * environment and stay out of this public repository. Without them the app works as usual
 * and says that this version can't receive notifications. M10 adds the store settings.
 */
export default function config({ config: shared }: ConfigContext): ExpoConfig {
  const { EAS_PROJECT_ID, ANDROID_PACKAGE, IOS_BUNDLE_ID, GOOGLE_SERVICES_JSON } = process.env;
  return {
    ...shared,
    name: shared.name ?? "Driving School",
    slug: shared.slug ?? "driving-school",
    android: {
      ...shared.android,
      ...(ANDROID_PACKAGE ? { package: ANDROID_PACKAGE } : {}),
      ...(GOOGLE_SERVICES_JSON ? { googleServicesFile: GOOGLE_SERVICES_JSON } : {}),
    },
    ios: { ...shared.ios, ...(IOS_BUNDLE_ID ? { bundleIdentifier: IOS_BUNDLE_ID } : {}) },
    extra: {
      ...shared.extra,
      ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
    },
  };
}
