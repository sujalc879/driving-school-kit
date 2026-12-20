# M2: Sign in and provision a driving school

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

A company admin signs in on the web, pairs an authenticator, proves it works, and creates **Test Motor School** and its first owner in one Save. The owner signs in on a physical **Moto G54**, replaces the temporary password and reaches an empty Home for that school. A sixth consecutive wrong password shows **Too many attempts**. When the admin sets the expiry to yesterday, the already-signed-in owner can still read the school. Saving a change shows **This school is read-only** and leaves the stored value intact. Extending the subscription restores Save.

The product owner approved this plan on 13 Dec 2026. The Decision Log records the admin auth boundary, first-login policy and the one owner edit needed for that end-to-end check.

## Progress

- [x] (2026-12-13 13:38 IST) Read the project instructions, architecture, decisions, research, Build Guide M2, and the M0/M1 implementation. Wrote the approval draft. File touched in planning: `docs/plans/M2-auth-roles-admin-schools.md`.
- [x] (2026-12-13 13:42 IST) Checked the plan against the required headings and code review rules. PostgreSQL and Redis were healthy. The existing workspace passed `pnpm verify` with 63 tests.
- [x] (2026-12-13 13:47 IST) The product owner approved M2 and the decisions below. Began implementation.
- [x] (2026-12-13 13:54 IST) Added shared contracts, phone/version/date helpers, API-scoped environment configuration and the composite device-session migration. Shared tests 11/11 and DB tests 51/51.
- [x] (2026-12-13 13:56 IST) Implemented credential exchange, TOTP, session rotation, revocation, password changes and limits in `apps/api/src/modules/auth/`, `apps/api/src/modules/admin/auth/` and `apps/api/src/plugins/`. The original 404 MFA test passed.
- [x] (2026-12-13 13:56 IST) Added admin Schools and owner profile services, transactional audit, version and write guards. School-management integration tests 5/5 and guard tests 2/2.
- [x] (2026-12-13 14:00 IST) Connected the role screens, credential stores and shared fetch client in `apps/app/app/` and `apps/app/src/`. Verified web enrolment, fresh-code sign-in, duplicate rejection and throttling in Chrome. Added the approved leading-plus email correction and regression cases in `packages/db/` and `apps/api/`.
- [x] (2026-12-20 12:43 IST) Recreated the isolated acceptance database, repeated admin provisioning, and verified the owner flow, secure restart, date-based expiry, suspension, reactivation and logout on the physical Moto G54. Reset the disposable database on port 54339 and stopped the temporary services.
- [x] (2026-12-20 12:44 IST) Rechecked the application-version threshold and strict auth inputs. Updated `README.md`, `apps/api/AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` and this plan. Reviewed the package manifests, `pnpm-lock.yaml`, `turbo.json`, `.env.example`, CI and both migrations. The workspace passed lint, typecheck, 99 tests and build.

- [x] (2026-12-20) Replaced both GitGuardian-flagged demo keys in PR #4 with per-run CI generation and one-time local generation.

## Surprises & Discoveries

`packages/db/src/auth.ts` already implements exact pre-login lookup through `public.auth_find_user(text)`. The M1 migration gives `app_user` permission to call this function. Its ordinary tenant policy hides admin users and their sessions because those rows have a null school. An admin session cannot be created or refreshed through an ordinary `withSchool` call.

The tracked `DATA_ENCRYPTION_KEY` examples in `.env.example` and `.github/workflows/ci.yml` each decode to 31 bytes. AES-256-GCM needs 32. The current Turbo dev environment also omits the admin database URL and auth keys. A working health screen exercises neither condition.

`packages/db/test/rls.test.ts` truncates shared test tables during setup and cleanup. The root test command can schedule packages concurrently. M2's API database suites need an execution order that survives a full workspace run. M1's `device_tokens` identifies a user and platform, which can be identical on two devices.

The initial lookup classified every string beginning with a plus sign as a phone. A valid email such as `+office@example.test` returned zero rows. The approved forward migration now distinguishes email by the at sign. The exact lookup, restricted grants and restored transaction-local setting have database coverage.

Prisma refused noninteractive create-only generation because the new unique index contains multiple columns. The existing primary key already makes the triple unique. M2 used a schema diff against M1, reviewed the SQL, added the check and foreign key, and replayed the full history on a clean database.

## Decision Log

The product owner approved the following decisions on **2026-12-13**. ADR-008 already approves passwords, 15-minute access tokens, rotating refresh tokens and admin TOTP. ADR-020 already approves the pre-login lookup. ADR-021 and the architecture now describe the resulting session and subscription rules.

- **Admin sessions.** Use one password entry point, `POST /v1/auth/login`. When it verifies an admin password on web, it returns a short-lived challenge. Complete admin TOTP and manage the resulting null-school session under `/v1/admin/auth/*`, with a separate admin refresh cookie scoped to `/v1/admin/auth`. School sessions keep the prescribed `/v1/auth` cookie path. This is an approved exception to the single auth namespace and cookie path in `apps/api/AGENTS.md`. The updated API guide documents both paths. The split keeps the existing database grants, the public login contract for school users, and the restriction on where the platform role can run. An admin-route prefix alone grants no access.
- **First login and session lifetime.** Set `must_change_password` on newly provisioned owners as well as trainers issued a temporary password. Existing M1 owners retain their stored flag. Until change succeeds, issue a single-use five-minute password-change ticket that can call only change-password. For a normal session, use a 30-day absolute refresh expiry and a 15-minute access expiry. Changing a password revokes prior sessions and issues one fresh session to the caller. Accept new passwords of 12–128 characters, including spaces, and reject reuse of the current password. Verify existing hashes without retroactively applying the new-password rules.
- **Admin second factor.** Use six-digit, 30-second authenticator codes (TOTP, a time-based one-time password) with at most one time step of clock skew. Offer manual setup with an account label, issuer and Base32 key. Keep an enrolment provisional until the admin confirms a code. Use a five-minute single-use challenge, a five-guess cap and an account/IP limit across new challenges. Persist the last accepted time step so a confirmed code cannot sign in again. A fresh sign-in always requires the second factor. This fits the approved dependencies.
- **An observable owner Save.** Bring forward just the school-name field from M3's owner Settings. A real GET and PATCH on the owner's school let the same phone prove a write succeeds, fails after expiry, and succeeds after reactivation. The rest of Settings belongs to M3. M8 still owns the nightly expiry job, persistent banner, push delivery and support impersonation.
- **Subscription dates.** In the admin form the selected date is the last usable day in Asia/Kolkata. Store the following Kolkata midnight as the exclusive UTC expiry. A null expiry has no time cutoff. A past cutoff, explicit `expired`, or `suspended` makes the school read-only immediately. Extending the date alone restores writes on an expired plan. In that transaction set an explicitly expired status to `active` unless the admin also requests a different status. Lifting suspension requires an explicit status change. Use the shared clock at request time.
- **Logout on a particular device.** Add a nullable session link to existing push-token rows. Logout deletes tokens bound to that session in the revocation transaction. Existing unbound rows survive migration. M8's registration will bind or reclaim the exact presented token on that device.

## Outcomes & Retrospective

New development checkouts generate their own encryption key. CI generates an ephemeral key for verification. Existing local keys stay in place so enrolled admins can continue signing in.

M2 passed its browser and Android acceptance checks. An admin can provision a new school and manage its subscription. The owner can sign in and replace a temporary password on the phone. The same active session observes plan changes immediately. M1 had 63 tests. M2 passed 99 across DB (52), API (22), shared (11), app (12) and worker (2). The integrations package currently has no test files. The six-package build and web export passed. Local verification covered desktop Chrome and Android. Hosted CI and physical iOS were outside this run.

## Context and Orientation

`docs/BUILD_GUIDE.md`, “M2 · Auth, roles, admin creates schools” (line 168), sets the milestone. In `docs/ARCHITECTURE.md`, “Roles and permissions”, “Rules the schema enforces”, “J. Subscription expiry”, “Screens” and “Security, reliability and operations” define the product boundaries. Admins use email, password and TOTP on web. Owners use email or phone plus password. Trainers use phone plus password and see only their own school and assigned students, with no financial fields. Students have no login. Expired schools retain viewing and export access. Tenant membership comes from a verified identity. RLS (PostgreSQL row-level security) then filters the transaction to that one school.

`packages/db/prisma/schema.prisma` already defines schools, users, auth sessions, device tokens and school-scoped audit records. M1 enforces one owner per school, global unique login identifiers, fixed user role and school, and consistency between a session and its user. The root school key is `schools.id`. `packages/db/src/index.ts` exports `findUserForLogin`, `withSchool`, `withPlatform` and `Tx`. Only the DB package owns database clients. `packages/db/seed/demo.ts` creates a demo admin without an enrolled factor, two established owners, and trainers flagged for password change. Reseeding preserves existing credentials and factors.

`apps/api/src/server.ts` builds Fastify with Zod, an allowed web origin, public `GET /health` and a structured 404. `packages/shared/src/contract/`, `packages/shared/src/errors.ts` and `packages/shared/src/time.ts` supply contracts, error codes and the injectable clock. `apps/app/app/index.tsx` currently shows health, and `apps/app/app/_layout.tsx` supplies the query client. The project uses Expo SDK 58. M0 recorded `API: ok` in Expo Go on this Moto G54. M2 must exercise sign-in in the native client.

## Plan of Work

**1. Contracts, configuration and storage.** Add the contracts below to shared, strict on input and explicit about response fields. Normalize email with trim/lowercase and Indian phone numbers with `normalizeIndianPhone()` to E.164 before lookup, rate limiting and writes. Use the same schemas on both clients. Add a shared role/permission map and release-version comparison. Set `expo.version` explicitly (initial app version `0.2.0`). Validate keys and minimum version at startup. Correct the two example AES keys with public, test-only 32-byte fixtures. Pass server settings through API-specific Turbo tasks so Expo receives only its public configuration. Order the API test task after the DB tests, and serialize any API fixture suites that reset the database.

Add an additive migration for `users.totp_last_step bigint NULL` and `device_tokens.session_id uuid NULL`. Use a unique parent key on `auth_sessions(school_id,user_id,id)`, an indexed composite FK from `device_tokens(school_id,user_id,session_id)`, and cascade on session deletion. Constrain the TOTP counter to admin users. Preserve existing nulls, M1 migrations, forced policies, checks, triggers, functions, partial indexes and `no_trainer_overlap`. Update the exact FK assertions in `packages/db/test/schema-guard.test.ts` and add integration coverage for the device relation. Run verification before continuing.

**2. Credentials and sessions.** Build feature modules under `apps/api/src/modules/auth/` and `apps/api/src/modules/admin/auth/`. For an unknown identity, use a dummy Argon2id verification and the same generic denial as a wrong password or inactive account. Match the role's allowed identifier. Treat platform as a transport selection, never as authority. For school logins use the school returned by exact lookup, then `withSchool` to recheck active status, role and the observed password hash before issuing a ticket/session. Hash passwords outside long DB transactions. Recheck before writing if credentials may have changed.

For an admin with a verified password, return a random opaque challenge and either the enrolment key or a request for the existing authenticator code. Keep short-lived challenge state in Redis, bound to the admin, purpose, observed credentials and web flow. Encrypt pending and confirmed TOTP secrets under `DATA_ENCRYPTION_KEY` with AES-256-GCM and a fresh nonce. Use atomic expiry, attempt counting and consumption. Verify the code before issuing any session or allowing a Schools read. At the challenge-only admin completion route, check the live account and password binding, expected enrolment state and last accepted time step under lock. Commit enrolment, replay counter and session together (or issue only a change ticket if flagged). A competing or expired challenge must restart password verification. Auth responses are `Cache-Control: no-store`. Keep passwords, seed keys, codes, cookies, tokens and login identifiers out of logs and audit payloads.

Use `jose` to sign access JWTs (short-lived signed identity assertions). Pin algorithm, issuer, audience and expiry. Bind the subject, session ID, school or null, role and platform to the stored row. Mint refresh tokens with a high-entropy rotating nonce and a separately authenticated envelope carrying the session ID, subject, school and platform. Use domain-separated keys derived from `REFRESH_TOKEN_PEPPER` for the envelope and stored digest. Verify authenticity before using routing fields or touching a session. Store only the current digest. In one locked transaction, compare the presented digest, rotate it and update `last_used_at`, or revoke that session on a genuine old token. Commit revocation before returning 401. Invalid tokens cannot revoke a session. Verify absolute expiry, active user, platform and revocation on refresh and every protected request. A logout revokes exactly that session and clears its cookie or local credential.

Implement change-password for a verified ticket or an active session with the current password. On success replace the hash, clear the flag, revoke prior sessions, remove their linked device tokens and issue the new credential atomically in the correct DB scope. Consume tickets once and reject stale hash bindings. Re-entering the password restarts an interrupted first login. A restricted ticket cannot refresh or access role routes.

**3. Request enforcement and school management.** Install Fastify hooks in `apps/api/src/plugins/{auth,school-context,app-version,errors}.ts` and a subscription guard. Register precise auth preconditions per route. Declare roles on protected routes and deny unclassified application routes by default. Verify the JWT signature and check its role and intended route before selecting a database role. For example, reject a signed admin JWT on an owner route before attempting a null-school user lookup. Perform the live session and account checks for requests that pass that boundary. Allow the public health probe and CORS preflight. Require `X-App-Version` on M2 application calls. For a missing, malformed or below-minimum client version return 426 and “Please update”. Compare numeric release components, including double digits, using the same format validation for the configured minimum. Limit login to five attempts per 15 minutes per normalized identifier and client IP, then return 429, `Retry-After` and “Too many attempts”. Use a keyed digest for the limiter key, trusted network peer information and shared Redis counters. Bound second-factor attempts separately. Enforce 300 requests per minute per authenticated user. Fail closed when the auth limiter or challenge store is unavailable.

For every tenant operation use `req.withSchool(tx => …)` with scope from the authenticated session. Check current plan status and cutoff inside the transaction that performs the write. Lock the school row with a lock that conflicts with an admin plan change, and use the same lock order across handlers. An expired or suspended school may GET. All tenant POST, PUT, PATCH and DELETE operations default to 403 `SCHOOL_READ_ONLY` before any mutation. Exempt only explicitly declared auth operations and future authorized exports. These exceptions still enforce authentication and role rules. Return 404 for another school's record and reject client-supplied tenant scope. The admin path parameter identifying a managed school selects a platform resource and is never passed to `withSchool` as a caller's tenant.

Build `apps/api/src/modules/admin/schools/` and `apps/api/src/modules/owner/school-profile/`. Under a verified admin session, list schools with cursor pagination (maximum 100). Create the school, its single owner with a temporary hash and the two creation audit entries in one `withPlatform` transaction. Derive the owner's school from the inserted school. A duplicate owner identifier returns 409 and rolls the entire transaction back. The admin chooses the temporary password for private handoff. Never return the password or hash. Set plan status/expiry and suspend via an audited update in the same transaction. Use the authenticated actor, affected school and entity IDs and an allowlist of non-sensitive changed fields. Keep auth events without a school out of this tenant audit table. The owner profile GET/PATCH reads or updates only the signed-in owner's school name. Audit that change for the same school in the same transaction.

**4. Expo web and native.** Add `apps/app/src/auth/` and `apps/app/src/api/client.ts` with one refresh in flight per session, including coordination between web tabs sharing a rotating cookie. Refresh once after access expiry, then replay only a request explicitly rejected before execution. Use in-memory access tokens, SecureStore for native refresh and credentialed fetch with a host-only httpOnly, Secure, SameSite=Lax refresh cookie on web. Clear role-specific query caches, tokens and pending operations when identity changes. The web client may retain a non-secret role/realm hint for choosing the refresh endpoint after reload. Reject browser-origin attempts to select native token delivery. Require an exact allowed Origin on browser auth mutations, JSON requests and credentialed CORS restricted to `APP_URL`. The admin flow accepts the web transport only. The server authorizes the verified role and factor on every admin operation.

Add Expo Router groups under `apps/app/app/` for login, TOTP setup/verification, forced password change, owner Home and school name, trainer Today and admin Schools. Role layouts guard direct links. Admin on native sees “Use the web”. Owner → `/(owner)/home`, trainer → `/(trainer)/today`, verified web admin → `/(admin)/schools`. A new school's Home has an empty state. Trainer Today has no fee fields. Keep M0 health diagnostics accessible at `/health` on the web app and preserve the reconnect test at its new screen location. Use the shared form schemas, pending-submit protection, accessible controls and visible API error messages. Automatic retries apply to safe reads. Auth submissions and business mutations require explicit handling of failure. Keep the user's typed school name after a rejected Save so they can see the error and reload the persisted value.

After each step run the relevant named tests, then `pnpm verify`, and update Progress, Surprises, Decisions and Outcomes with the time and files touched. After approval record any change of direction in a dated note at the end. Update the architecture, ADR and relevant local instructions in the same implementation change as the approved decisions.

## Concrete Steps

Work from the repository root with Node 26.14.0 and pnpm 9.15.9. During **implementation**, start with the existing lockfile and disposable local services:

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
docker compose ps
pnpm db:migrate -- --test
pnpm verify
```

Expect healthy PostgreSQL and Redis, applied test migrations and a zero exit. Add the approved API dependencies with `pnpm --filter @ds/api add @fastify/cookie jose @node-rs/argon2 otpauth`, shared phone parsing with `pnpm --filter @ds/shared add libphonenumber-js`, and forms with `pnpm --filter @ds/app add react-hook-form @hookform/resolvers`. From `apps/app`, check the installed Expo major and matching versioned documentation before writing native code, then run `npx expo install expo-secure-store`.

After editing the Prisma schema, run the following from the root. **Inspect the generated SQL and add the hand-written constraints before the deploy commands.** Use a disposable development DB for the clean reset required by verify-change.

```sh
pnpm db:migration:new -- --name m2_auth_device_binding
pnpm db:generate
pnpm db:migrate
pnpm db:migrate -- --test
pnpm db:seed
pnpm --filter @ds/db test
```

Expect both the development and test databases to report the new migration applied, the seed to print the demo admin login and the schema/RLS tests to pass. Run these checks when all M2 routes and screens are connected.

```sh
pnpm --filter @ds/shared test
pnpm --filter @ds/api test src/modules/auth
pnpm --filter @ds/api test src/modules/admin
pnpm --filter @ds/api test src/plugins/school-context.test.ts
pnpm --filter @ds/app test
pnpm build
pnpm verify
```

Expect passing contract, real-database route, client and existing regression suites, plus a successful web export. As required by verify-change for the future migration, confirm the local development database is disposable, run `pnpm db:reset` before accumulating manual evidence, and rerun `pnpm verify`. The planning-only change needs no migration, generation or reset.

## Validation and Acceptance

**Red to green.** First add the API test `requires a second factor before a web admin can list schools`. Post the seeded admin login with valid version and allowed Origin through `buildApp().inject()`. On M1 the password request returns 404. On M2 it returns 200 with an enrolment challenge, no access/refresh credential, and the Schools request receives 401. After confirmation it receives 200. Record the initial failure and passing run. Use real PostgreSQL `driving_school_test` with `app_user` for tenant paths and only the admin role for platform paths, local Redis with a unique test-key prefix, injectable time and fake/local external drivers. Never clear shared Redis to reset one case.

| Test to implement | Required observation |
| --- | --- |
| `confirms enrolment once and requires TOTP on later admin sign-ins` | Setup key only on initial setup. Wrong, expired, reused or over-attempt challenges, reused codes, and concurrent confirmations cannot mint a second session. Verify encrypted storage, no cleartext in logs/audit, native admin rejection and session denial before TOTP. |
| `normalizes logins and throttles the sixth wrong password` | Owner email/canonical phone succeed, trainer phone and admin email enforce role rules. Wrong password, inactive and unknown identity have the same denial. Five wrong attempts then 429 with the exact UI message. Equivalent spellings share the bucket, a separate bucket works, attempts resume after 15 minutes. Verify general 300/min limit separately. |
| `forces temporary password change before any protected access` | New owner and seeded trainer must change. GET/Home, admin, refresh and reused/expired ticket all fail with a restricted credential. Old password and revoked sessions fail after change. A stored M1 owner without the flag signs in normally. |
| `rotates once and commits revocation on authentic reuse` | Both transports survive access-token expiry, rotate and respect absolute expiry. Test revoked/inactive user on a still-valid JWT, bad signature, wrong purpose/platform, malformed token, replay and racing refreshes. Genuine reuse invalidates the resulting token on that device. A forged token leaves it usable. Another device retains its session. Logout removes only the matching device token, and works from an expired school. |
| `restricts browser credentials and checks the client version` | Web refresh lives only in its correctly flagged, path-scoped cookie, scoped logout clears it, native receives refresh only in JSON. Untrusted origins, incorrect delivery modes, missing/invalid/old version and below-minimum numeric components are rejected. Equal and newer versions and public health succeed. Web reload and concurrent 401s use coordinated refresh. |
| `provisions one owner and audits committed admin actions` | 201 with school and owner, exactly two scoped creation events. Malformed data or a supplied tenant ID returns 400. Duplicate owner, simultaneous duplicates or an audit failure leave no partial school. List pagination and plan changes, suspension and reactivation work. Audit school, actor, before/after fields and rollback are verified. An authenticated owner or trainer receives 403 on every admin school-management route. An admin JWT sent to an owner endpoint receives 403 without opening a platform transaction. |
| `isolates school reads and rejects expired writes in the same transaction` | Two schools, multiple sessions and a trainer. Explicit scope injection fails. Each owner reads/updates only their own name. Other-school IDs are inaccessible (404 on resource lookup). Trainer cannot edit it. Before cutoff Save succeeds. At cutoff both a current and a new session can read, and all guarded mutation methods return 403 with unchanged data/audit count. Cover explicit expiry, suspension, null expiry and a concurrent plan change. A future-date-only PATCH reactivates a persisted expired school and leaves a suspended school read-only. Exercise all four write methods and future export permission through test-only registered handlers, with no production test routes. |
| `routes each role and preserves the read-only Save error` | Client tests exercise first-login redirect, blocked deep links, native admin fallback, web cookie fetch vs native SecureStore, clearing another user's cached data, update-required screen, and the empty Home with server-denied Save. Trainer UI and its response schema exclude money fields. |

**Manual setup.** From the root run `pnpm db:seed` and `pnpm dev`. Use the printed password for `admin@example.test`. Use fresh disposable local secrets in the ignored `.env` for this exercise. If its AES example is still 31 bytes, generate a key once with `openssl rand -base64 32` before pairing the authenticator. Preserve an existing valid key. Leave `CLOCK_OVERRIDE` blank and enable automatic time on the authenticator phone. Open `http://localhost:8081` on the laptop with `APP_URL=http://localhost:8081` and the web API base `http://localhost:4000`. Use a localhost browser that supports Secure cookies on loopback, or trusted local HTTPS.

**Admin web sign-in and provisioning.** Sign in with the seed admin. On the first challenge enter the displayed setup key in an authenticator, choose time-based codes and type its current code. Schools opens only after confirmation. Sign out, sign in again and confirm there is a code prompt without a setup key. Try an incorrect code, then a fresh valid code. In Schools create `Test Motor School`, receipt prefix `TMS`, status `active`, expiry seven days from today, owner `Test Owner`, login `test-owner@example.test`, and a private temporary password meeting the form rules. Expect one new list entry. Repeating the submission with that email reports the duplicate and leaves the school count unchanged.

**Owner's first sign-in on the Moto G54.** Keep the admin signed in on the laptop. With the Moto on the same Wi-Fi and SDK 58-compatible Expo Go (or an SDK-matched dev build), point the native client at the laptop. One way to keep both clients usable at once is USB debugging: `adb devices` must list the authorized Moto, then `adb reverse tcp:4000 tcp:4000`; the existing localhost API base now also works on the Moto. Scan the Expo LAN QR in the native client. Without USB, start a second Metro instance from the root with `EXPO_PUBLIC_API_URL=http://<laptop-LAN-IP>:4000 pnpm --filter @ds/app exec expo start --lan --port 8082` (substitute the actual address), then scan its QR. Keep the desktop web client on localhost. Use only disposable credentials on the development LAN.

Enter the new owner email and temporary password on the Moto. Check that Change password is the only reachable flow, choose a new private password, and see **Home** for Test Motor School with no entries. Close and reopen the native app. It restores the owner's session. Open the school-name field, save `Test Motor School Active`, reload, and see that exact name. This establishes that the phone can really save before testing expiry.

**Six wrong passwords.** In a separate web session or private window use the seeded `owner2@example.test` with the same wrong password six times within 15 minutes from one IP. Use a fresh bucket. The first five report invalid credentials. The sixth shows **Too many attempts** and HTTP 429. Leave the Test Motor School owner session on the Moto intact.

**Expired reads and rejected writes.** In the still-signed-in admin browser set that school's last usable date to yesterday in Kolkata and save. On the Moto, reload Home and the name field. Both open and show the saved name. Enter `Test Motor School Blocked` and tap Save. Expect **This school is read-only**, API 403 `SCHOOL_READ_ONLY`, and `Test Motor School Active` after reload. Make a second Save attempt and observe the same result. Extend only the expiry date to a week from today. Save `Test Motor School` on the same phone and reload successfully. Suspend the school and repeat the read/denied-save check, then reactivate it. Record the device, app version, observed screens, response codes and test totals with credentials redacted.

## Idempotence and Recovery

Repeat generation, reviewed migration deploy, seed and verification as needed. Preserve an applied migration and repair it with a forward migration. Rehearse a clean apply on a disposable local DB. Before applying elsewhere, retain a backup. The added nullable fields allow rolling the app back against the additive schema. Restore a matching backup if data recovery is necessary. Never drop a shared database to rerun a first-login demonstration.

An abandoned TOTP setup expires. Restart login and confirm the newly issued challenge. After successful enrolment use the existing authenticator on repeat runs. Loss of the demo authenticator requires a fresh disposable test database or a coordinated operator recovery outside the login flow. A seed rerun cannot reset MFA. After an ambiguous provisioning response, reload the Schools list and search the created name before retrying with the same owner email. After a lost refresh response, an older unrecognized credential or confirmed token reuse, sign in again. Clear only the affected local credential. Return the demo school to active with a future expiry and restore local connectivity settings after the manual checks.

## Artifacts and Notes

The initial MFA acceptance test on M1 failed as expected at login (HTTP 404, expected 200).

Expected read-only response after implementation:

```json
{"error":{"code":"SCHOOL_READ_ONLY","message":"This school is read-only","details":{}}}
```

Chrome enrolled the demo admin using a disposable time-based code generator. A subsequent login rejected an incorrect code (401), then accepted a fresh code. Provisioning returned 201, and a duplicate owner returned 409 with one school entry. A separate browser context saw five 401 responses and then 429 with “Too many attempts”.

On 20 Dec 2026, Expo Go on the Moto G54 ran app version 0.2.0 via USB. After Change password, Home displayed “Test Motor School” and “No classes to show.” Reopening restored Home and the database showed a refreshed Android session. Saving “Test Motor School Active” persisted. An admin set the last usable day to 19 Dec 2026. Two Save attempts showed “This school is read-only” and Reload showed the prior name. Extending the date to 27 Dec restored Save on the same phone. Suspension denied two more attempts and preserved the name. After reactivation and logout, there were zero active sessions. The audit table held one school creation, one owner creation and six successful school updates.

The isolated database replayed all four migrations and seeded both demo schools on reset. Temporary credentials and the verification database were removed. Development and test databases received only the reviewed forward migrations, with ordinary test fixtures confined to the test database.

## Interfaces and Dependencies

M2 exposes the following public API. All M2 application calls send `X-App-Version`. Bodies and responses are strict Zod schemas exported from `@ds/shared/contract`. Use the existing error envelope and add `INVALID_INPUT`, `INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `INVALID_TOTP`, `PASSWORD_CHANGE_REQUIRED`, `TOO_MANY_ATTEMPTS`, `APP_UPDATE_REQUIRED` and `SCHOOL_READ_ONLY` to `@ds/shared/errors` alongside existing `FORBIDDEN`, `NOT_FOUND`, `ALREADY_EXISTS` and `SERVICE_UNAVAILABLE`.

| Method and path | Request and successful result |
| --- | --- |
| `POST /v1/auth/login` | `{login,password,platform:"web"\|"android"\|"ios"}` → 200 discriminated by `next`: `signed_in`, `change_password` (ticket), `enrol_totp` (challenge, issuer, account, setupKey), or `verify_totp` (challenge). |
| `POST /v1/admin/auth/totp` | `{challenge,code}` → 200 signed-in web session or password-change ticket. This route accepts only a live password-verified admin challenge. |
| `POST /v1/auth/refresh`, `POST /v1/admin/auth/refresh` | School web or admin web sends the realm's cookie with an empty JSON body. Native school session sends `{refreshToken}`. Returns 200 signed-in with rotated refresh credential in the original transport. |
| `POST /v1/auth/logout`, `POST /v1/admin/auth/logout` | Present the session's refresh credential as for refresh. Revoke and clear it, return 204. |
| `POST /v1/auth/change-password`, `POST /v1/admin/auth/change-password` | `{ticket,newPassword}` or authenticated `{currentPassword,newPassword}` → 200 fresh signed-in session in the originating transport. |
| `GET /v1/admin/schools` | Optional opaque `cursor` and integer `limit` (default 25, max 100) → 200 `{items:SchoolSummary[],nextCursor:string\|null}` in stable order. |
| `POST /v1/admin/schools` | `{name,receiptPrefix,planStatus,expiryDate,owner:{name,email?,phone?,temporaryPassword}}`, with at least one owner identifier → 201 `{school:SchoolSummary,ownerId}`. |
| `PATCH /v1/admin/schools/:id` | UUID of managed school plus nonempty subset of `{planStatus,expiryDate}` → 200 `SchoolSummary`. Status includes trial, active, expired and suspended. |
| `GET /v1/owner/school-profile`, `PATCH /v1/owner/school-profile` | GET → 200 `{name,readOnly}`. PATCH `{name}` → 200 same projection. Both use the authenticated school. |

`SchoolSummary` carries `id,name,receiptPrefix,planStatus,expiryDate,readOnly`. Dates in the admin contract are `YYYY-MM-DD | null`. A signed-in response is `{next:"signed_in",accessToken,expiresIn:900,role,platform}` plus `refreshToken` on native only. Role and platform in responses guide navigation. Server-side authorization uses verified credential and database state. Name the cookies `ds_refresh` and `ds_admin_refresh`, with the respective paths in the Decision Log.

Add shared `normalizeIndianPhone(input: string): string` and `isSchoolReadOnly(status: PlanStatus, expiresAt: Date | null, at: Date): boolean`. The auth plugin attaches `request.session: {userId:string,sessionId:string,schoolId:string|null,role:UserRole,platform:Platform}` to authenticated requests. School-only `request.withSchool<T>(fn:(tx:Tx)=>Promise<T>):Promise<T>` rejects null scope. Keep pre-login lookup in `@ds/db` and reuse `withSchool`/`withPlatform`. New database columns are nullable `users.totp_last_step` and `device_tokens.session_id`. No new table or database login role is proposed.

Use the approved libraries named in Concrete Steps, existing `ioredis` for limits/challenges, and Node crypto for randomness, AES-GCM and keyed digests. Existing env names are `JWT_ACCESS_SECRET`, `REFRESH_TOKEN_PEPPER`, `DATA_ENCRYPTION_KEY`, `MIN_APP_VERSION`, `APP_URL`, `EXPO_PUBLIC_API_URL`, `DATABASE_URL`, `DATABASE_ADMIN_URL`, `REDIS_URL` and the corresponding existing test DB settings. The plan introduces no new environment variable or unapproved production dependency.


Revision on 13 Dec 2026. The owner approved the leading-plus email fix after the login regression exposed it. The implementation uses the existing Redis client for atomic rate counters and challenge consumption. The school integration suite covers both admin and owner endpoints.

Revision on 20 Dec 2026. Work resumed after interruption with the earlier implementation intact. The new isolated walkthrough used a fresh TOTP enrolment, a disposable database and temporary USB mappings. The final verification covered both migrations and the full working tree.
