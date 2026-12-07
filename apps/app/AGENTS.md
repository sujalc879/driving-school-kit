# apps/app — Expo app (owner + trainer on Android, iOS and web; admin on web)

`create-expo-app` may generate its own `AGENTS.md`, `CLAUDE.md` and `.claude/` here. If it does, merge: keep this file's content first and append Expo's generated guidance under a heading "Expo defaults". Delete `CLAUDE.md` and `.claude/` unless the user wants them.

## Structure (Expo Router)

```
app/_layout.tsx            providers: QueryClient, AuthProvider, theme; redirects by role
app/(auth)/login.tsx, change-password.tsx
app/(trainer)/today.tsx, students/index.tsx, students/[id].tsx, reschedule/[sessionId].tsx
app/(owner)/home.tsx, students/…, trainers/…, schedule.tsx, courses/…, fees.tsx, settings/…
app/(admin)/…              web only: the layout renders a "Use the web" screen when Platform.OS !== 'web'
src/api/client.ts          fetch wrapper: base URL, auth header, refresh on 401, X-App-Version, error mapping
src/api/hooks/*.ts         TanStack Query hooks per feature; types from @ds/shared/contract
src/auth/                  token storage: SecureStore on native, cookie (credentials: 'include') on web
src/ui/                    small component kit: Button (min 48 px), Card, Field, Money, DateText, EmptyState, ErrorBanner
src/lib/format.ts          re-exports formatINR, formatDate, formatTime from @ds/shared
```

## Rules

- **Use the latest stable Expo SDK at M0.** Install native packages with `npx expo install <pkg>` so the versions match the SDK. Don't hand-pin versions of `expo-*` or `react-native-*`.
- Web output is a single-page app (`web.output: "single"`), because everything sits behind a login.
- **Role routing.** After login, owner → `/(owner)/home`, trainer → `/(trainer)/today`, admin → `/(admin)/schools` (web only). Each group's layout guards its role.
- **Trainer screens never show money.** The API doesn't send it, and the UI must have no place for it.
- **Forms:** react-hook-form + Zod resolver, using the same schema as the API. Admission and payment forms create one `clientRequestId` (UUID) when the form opens and send it with every retry.
- **Network:** TanStack Query with retry (3, exponential). Disable submit buttons while a request is pending. Show a non-blocking "Offline — will retry" banner when the network is down. There is no offline write queue in phase 1.
- **Tick + Undo:** after a successful tick, show a 60 s Undo bar. Undo calls `DELETE /v1/trainer/ticks/:id`.
- **Calling:** `Linking.openURL('tel:' + phone)`.
- **Files:** receipts and exports open through `expo-sharing` on native, and as a download link on the web.
- **Push:** `expo-notifications`. Register after login, send the token to `POST /v1/devices`, and delete it on logout. Ask for permission with an explanation screen first.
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
