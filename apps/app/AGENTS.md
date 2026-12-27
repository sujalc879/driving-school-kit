# apps/app — Expo app (owner + trainer on Android, iOS and web; admin on web)

`create-expo-app` may generate its own `AGENTS.md`, `CLAUDE.md` and `.claude/` here. If it does, merge: keep this file's content first and append Expo's generated guidance under a heading "Expo defaults". Delete `CLAUDE.md` and `.claude/` unless the user wants them.

## Structure (Expo Router)

```
app/_layout.tsx            providers: QueryClient, AuthProvider, theme; redirects by role
app/(auth)/login.tsx, change-password.tsx
app/(trainer)/today.tsx, students/index.tsx, students/[id].tsx, reschedule/[sessionId].tsx
app/(owner)/home.tsx, students/…, trainers/…, schedule.tsx, courses/…, fees.tsx, settings/…
app/(admin)/schools/…, messages.tsx, jobs.tsx, templates.tsx, audit.tsx
                           web only: the layout renders a "Use the web" screen when Platform.OS !== 'web'
src/api/client.ts          fetch wrapper: base URL, auth header, refresh on 401, X-App-Version, error mapping
src/api/hooks/*.ts         TanStack Query hooks per feature; types from @ds/shared/contract
src/admin/                 admin navigation, texts and the support bar
src/monitoring/            error reports without private data, and the page for a screen that failed
src/auth/                  token storage: SecureStore on native, cookie (credentials: 'include') on web
src/ui/                    small component kit: Button (min 48 px), Card, Field, Money, DateText, EmptyState, ErrorBanner
src/lib/format.ts          re-exports formatINR, formatDate, formatTime from @ds/shared
```

## Rules

- **Use the latest stable Expo SDK at M0.** Install native packages with `npx expo install <pkg>` so the versions match the SDK. Don't hand-pin versions of `expo-*` or `react-native-*`.
- Web output is a single-page app (`web.output: "single"`), because everything sits behind a login.
- **Role routing.** After login, owner → `/(owner)/home`, trainer → `/(trainer)/today`, admin → `/(admin)/schools` (web only). Each group's layout guards its role.
- **Support view.** An admin can look at a school through the owner screens. `Sessions` holds the view in memory, sends `/v1/owner/…` to the support address and clears the cache when it opens or ends. Ask `screenRole(state)` whose screens these are, never `state.role`. Hide actions on the person's own account with `useSupport()`. Switch every button that saves off with the server's `readOnly`.
- **Trainer screens never show money.** The API doesn't send it, and the UI must have no place for it.
- **Forms:** react-hook-form + Zod resolver, using the same schema as the API. Admission and payment forms create one `clientRequestId` (UUID) when the form opens and send it with every retry.
- **Network:** TanStack Query with retry (3, exponential). Disable submit buttons while a request is pending. Show a non-blocking "Offline — will retry" banner when the network is down. There is no offline write queue in phase 1.
- **Tick + Undo:** after a successful tick, show a 60 s Undo bar. Undo calls `DELETE /v1/trainer/ticks/:id`.
- **Calling:** `Linking.openURL('tel:' + phone)`.
- **Files:** receipts and exports open through `expo-sharing` on native, and as a download link on the web.
- **Push:** `src/push/`, native only. Screens import `src/push`, which is empty on the web. Only `device.ts` touches `expo-notifications`, and it loads the module only outside Expo Go and with an Expo project ID. Explain first, then let the phone ask. Register again at each start with `POST /v1/devices`; signing out removes the token on the server. A push carries only its kind, and `screen.ts` decides where a tap leads.
- **Errors:** show `errorMessage(error)`, never `error.message` of an unknown error. `useAction` and the query client report mistakes of the app through `reportError()`. It drops what belongs to a normal day (an answer of the API, a lost connection, a text of ours) and never sends an error's text, an address or a record. Sentry loads with the first report, because its script is as big as half the app.
- **Accessibility and sunlight:** minimum touch target 48 px, body text ≥ 16 px, WCAG AA contrast, no meaning carried by colour alone.
- **WhatsApp connect (owner):** the web page loads Meta's JS SDK and runs Embedded Signup. On native, the Settings button opens that web page in the browser (`expo-web-browser`).
- Keep screens thin. Logic and formatting belong in hooks and `@ds/shared`.

## Builds

- EAS profiles in `eas.json`: `development` (dev client), `preview` (internal distribution), `production` (store).
- App identifiers come from `app.config.ts` and env vars, never hard-coded.
- `EXPO_PUBLIC_API_URL` selects the API.

## Tests

- Logic hooks and utilities: Vitest (or jest-expo if the Expo template needs it; record the choice in DECISIONS).
- Screens: a few render tests for the trainer Today and Checklist screens.
- End-to-end on the web build with Playwright: login → tick → undo (milestone M9).

## Expo defaults

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. This repo's route directory is `apps/app/app/` (`app/` relative to this package). Place screens and `_layout.tsx` files there. Keep shared components, hooks and utilities in `src/`. Expo gives `src/app/` precedence when both directories exist, so keep a single route tree.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
