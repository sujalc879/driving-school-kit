# apps/api — Fastify REST API

## Shape

```
src/server.ts                 builds the Fastify app (exported for tests via buildApp())
src/plugins/auth.ts           verifies the access JWT → request.session { userId, schoolId, role }
src/plugins/school-context.ts helper: req.withSchool(fn) = withSchool(req.session.schoolId, fn)
src/plugins/errors.ts         maps thrown AppError / Zod errors to the standard error shape
src/plugins/app-version.ts    reads X-App-Version; returns 426 below MIN_APP_VERSION
src/modules/<feature>/        routes.ts, service.ts, schema.ts (re-exports @ds/shared/contract), *.test.ts
src/webhooks/whatsapp.ts      GET verify + POST receive (raw body for signature)
```

## Request rules

- Routes declare `config: { roles: ['owner'] }` (or `trainer`, `admin`). The auth plugin rejects any other role with 403. Unauthenticated routes: `/v1/auth/*`, `/v1/webhooks/*`, `/health`.
- Validate params, query and body with the Zod schema from `@ds/shared/contract`, and serialise responses with it too. That way trainer responses physically can't include fee fields.
- Tenant data goes through `req.withSchool(tx => service.fn(tx, …))`. Admin routes live under `/v1/admin/*` and may use `withPlatform`.
- Expired or suspended schools: a plugin blocks every non-GET request with `SCHOOL_READ_ONLY` (403), except auth and export requests.
- Creates that the app may retry (admission, payment) require a `clientRequestId` in the body. If that ID already exists, return the stored result with 200 instead of 201.
- Enqueue jobs after the transaction commits (use the `afterCommit` helper), never inside it.
- Pagination: cursor-based (`?cursor=&limit=`, max 100).
- Rate limits: login 5 / 15 min per phone+IP; everything else 300 / min per user.

## Auth

- `POST /v1/auth/login` → access token (15 min) + refresh token.
  - Web: the refresh token goes in an httpOnly, Secure, SameSite=Lax cookie, path `/v1/auth`.
  - Native: the refresh token is returned in the body, and the app keeps it in `expo-secure-store`.
- `POST /v1/auth/refresh` rotates the refresh token. Reusing an old one revokes that session.
- `POST /v1/auth/logout` revokes the session and deletes the device's push token.
- Admins must pass TOTP after the password. Users with `must_change_password` can only call `POST /v1/auth/change-password` until they do.
- Every authenticated request reloads `is_active` and the session's `revoked_at` (cached ≤ 30 s), so deactivation takes effect almost at once.

## WhatsApp webhook

- `GET` echoes `hub.challenge` when `hub.verify_token` matches `META_WEBHOOK_VERIFY_TOKEN`.
- `POST` computes the HMAC-SHA256 of the **raw** body with `META_APP_SECRET` and compares it in constant time with `X-Hub-Signature-256`. If it doesn't match: 401, and nothing is stored. If it does: store the payload, enqueue `whatsapp.inbound`, return 200 within a few ms.

## Tests

- Use `buildApp()` + `app.inject()` against the test database. No HTTP server, no network.
- Each module has at least: a happy path, validation failure, wrong role (403), and cross-tenant access (404 — don't reveal that the record exists).
- Use the factories in `@ds/db/test`. Set the clock with `setTestNow('2026-12-08T07:00:00+05:30')`.
