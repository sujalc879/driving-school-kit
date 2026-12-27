# apps/api — Fastify REST API

## Shape

```
src/server.ts                 builds the Fastify app (exported for tests via buildApp())
src/plugins/auth.ts           verifies the access JWT → request.session { userId, schoolId, role }
src/plugins/school-context.ts helper: req.withSchool(fn) = withSchool(req.session.schoolId, fn)
src/plugins/errors.ts         maps thrown AppError / Zod errors to the standard error shape and reports our own failures
src/plugins/endpoints.ts      remembers every address, for the cross-school test
src/plugins/request-log.ts    one log line per request, without private data
src/queue-watch.ts            reports jobs that no worker takes
src/plugins/app-version.ts    reads X-App-Version; returns 426 below MIN_APP_VERSION
src/modules/<feature>/        routes.ts, service.ts, schema.ts (re-exports @ds/shared/contract), *.test.ts
src/webhooks/whatsapp.ts      GET verify + POST receive (raw body for signature)
src/cli/                      commands for a server: setup, keys, admin (see docs/RUNBOOK.md)
```

## Request rules

- Routes declare `config: { roles: ['owner'] }` (or `trainer`, `admin`). The auth plugin rejects any other role with 403. The public health probe, preflights, and credential-exchange handlers have their own entry requirements. Mark each auth exchange explicitly and validate the password, challenge, refresh credential or authenticated session it requires. Future public webhooks must verify their signatures.
- Validate params, query and body with the Zod schema from `@ds/shared/contract`, and serialise responses with it too. That way trainer responses physically can't include fee fields.
- Tenant data goes through `req.withSchool(tx => service.fn(tx, …))`. Admin routes live under `/v1/admin/*` and may use `withPlatform`.
- Expired or suspended schools: a plugin blocks every non-GET request with `SCHOOL_READ_ONLY` (403), except auth, export and phone registration requests.
- Every owner GET route also gets a read-only copy for the admin's support view (`src/plugins/support-view.ts`). Its handler must use `req.withSchool` and must not write or lock rows. Add a sample address to `src/modules/admin/support/support.test.ts` when you add a route.
- Creates that the app may retry (admission, payment) require a `clientRequestId` in the body. If that ID already exists, return the stored result with 200 instead of 201.
- Enqueue jobs after the transaction commits (use the `afterCommit` helper), never inside it.
- Log only through `app.monitor`, with the fields in `@ds/integrations/monitoring`. Never log an address, a body or an error's text. Give an `AppError` with a 5xx status its `cause`, so that the log can say why.
- Pagination: cursor-based (`?cursor=&limit=`, max 100).
- Rate limits: login 5 / 15 min per normalized login identifier + IP and 100 / 15 min per IP; everything else 300 / min per user. `src/plugins/proxy.ts` decides whose IP that is.
- Read settings with `setting()` from `@ds/shared/settings`. It names a missing one in the log without its value. Production refuses to start without its choices.

## Auth

- `POST /v1/auth/login` verifies an email or Indian phone and password. Web admin passwords produce only a short-lived enrolment or verification challenge. `POST /v1/admin/auth/totp` confirms the code. A user with `must_change_password` receives only a single-use password-change ticket.
- The web client keeps access tokens in memory. Use a host-only httpOnly, Secure, SameSite=Lax refresh cookie scoped to the session realm. School cookie `ds_refresh` uses `/v1/auth`. Admin cookie `ds_admin_refresh` uses `/v1/admin/auth`. Validate the exact app origin for browser credential exchanges. Native school logins receive refresh in the response and store it in SecureStore.
- Each auth realm implements `POST /refresh`, `POST /logout` and `POST /change-password` relative to its prefix. Refresh rotates the credential. Genuine reuse revokes that session. Logout also removes only the device tokens linked to it. A successful password change revokes prior sessions and issues a new one.
- Reload live account and session state on protected calls. Check the signed role and the route's realm before selecting a database role. Use `withSchool` for school requests, and `withPlatform` only under the authorized admin namespace. The tenant write helper locks and checks the school row in the mutation transaction.

## WhatsApp webhook

- `GET` echoes `hub.challenge` when `hub.verify_token` matches `META_WEBHOOK_VERIFY_TOKEN`.
- `POST` computes the HMAC-SHA256 of the **raw** body with `META_APP_SECRET` and compares it in constant time with `X-Hub-Signature-256`. If it doesn't match: 401, and nothing is stored. If it does: store the payload, enqueue `whatsapp.inbound`, return 200 within a few ms.

## Tests

- Use `buildApp()` + `app.inject()` against the test database. No HTTP server, no network.
- Each module has at least: a happy path, validation failure, wrong role (403), and cross-tenant access (404 — don't reveal that the record exists).
- `src/cross-school/` tries every address of the running API with another school's records. A new address, or a new ID in an old contract, fails until `requests.ts` has a valid sample request. An address without a sign-in must be on its short list of public ones, with the reason.
- Use the factories in `@ds/db/test`. Set the clock with `setTestNow('2026-12-08T07:00:00+05:30')`.
