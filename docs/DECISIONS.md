# Decisions (ADR log)

Each entry records a choice, the reason for it, and what would make us change it. **Codex: append new ADRs at the end with the next number; never rewrite an accepted one. Supersede it with a new ADR instead.** Status values: Accepted, Proposed (needs the owner's OK), Superseded by ADR-xxx.

---

## ADR-001 · TypeScript monorepo with pnpm workspaces + Turborepo
**Status:** Accepted · 2026-12-07
**Decision:** One repository holds `apps/api`, `apps/worker`, `apps/app` and `packages/{db,shared,integrations}`. Package scope `@ds/`. Node.js current LTS, pinned in `.nvmrc` and in `engines`.
**Why:** One language end to end. The API contract (Zod schemas) is shared by server and app. A coding agent can change a field in one place and have type errors show every place that must follow.
**Revisit if:** the team grows and wants separate deploy cadences per app (still possible inside a monorepo).

## ADR-002 · API: Fastify + Zod, REST under /v1
**Status:** Accepted
**Decision:** Fastify with `fastify-type-provider-zod`. Schemas live in `@ds/shared/contract`. JSON REST, cursor pagination, one error shape.
**Why:** Fastify is light and fast with a good plugin model (auth, rate limits, raw body for webhooks). Plain REST suits the native app, the web build and any future native rewrite.
**Rejected:** NestJS (more ceremony than this size of app needs); tRPC (ties the clients to TypeScript and makes public webhooks awkward).

## ADR-003 · PostgreSQL + Drizzle ORM; tenant isolation with forced RLS and three roles
**Status:** Superseded by ADR-019 (ORM changed to Prisma; the RLS and role design below still applies)
**Decision:** PostgreSQL (latest version supported by AWS RDS at M1). Drizzle schema + drizzle-kit migrations, plus hand-written SQL migrations for RLS, `btree_gist` and the exclusion constraint. Roles: `app_owner` (migrations), `app_user` (tenant policy), `app_admin` (platform policy). No `BYPASSRLS`. Tenant context via transaction-local `set_config('app.school_id', …, true)` inside `withSchool()`.
**Why:** Drizzle is SQL-first, so RLS and constraints stay visible. Transaction-local settings are safe with connection pools. Per-role policies avoid `BYPASSRLS`, which managed Postgres may restrict.
**Revisit if:** query patterns become too complex for Drizzle (use raw SQL via `tx.execute(sql…)`, which is allowed).

## ADR-004 · One Expo app for owner, trainer and admin
**Status:** Accepted
**Decision:** Expo (the latest stable SDK at M0) with Expo Router. Owner and trainer route groups on Android, iOS and web. The admin route group is web-only. Web output is a single-page app. EAS Build / Submit / Update.
**Why:** It meets "app and website for owner and trainer" with one codebase. Expo publishes official agent skills and a Codex plugin (`codex plugin add expo@openai-curated`), which helps Codex follow current Expo practice.
**Revisit if:** the admin panel grows into heavy data tables. Then split it into its own web app.

## ADR-005 · Background work: BullMQ + Redis, with an outbox
**Status:** Accepted
**Decision:** BullMQ queues in `apps/worker`. Side effects are recorded as database rows in the same transaction (outbox). Jobs are enqueued after commit, and a sweeper re-enqueues stuck rows every minute.
**Why:** The user never waits on Meta, PDFs or push. No message is lost if the API crashes between commit and enqueue.

## ADR-006 · Documents: Playwright HTML→PDF; exceljs for Excel
**Status:** Accepted
**Decision:** Receipts and PDF reports are HTML templates printed by Playwright Chromium in the worker. Excel exports use exceljs.
**Why:** HTML templates are easy to brand and change. Chromium renders ₹ and Indian names correctly with bundled Noto fonts.

## ADR-007 · Push notifications: Expo push service
**Status:** Accepted
**Decision:** `expo-notifications` in the app and `expo-server-sdk` in the worker.
**Why:** One API for FCM and APNs, and token handling is done for us.

## ADR-008 · Authentication built in-house
**Status:** Accepted
**Decision:** Argon2id (`@node-rs/argon2`) password hashes. 15-minute JWT access tokens (`jose`). Rotating refresh tokens stored hashed in `auth_sessions`, with reuse detection. TOTP (`otpauth`) for admins. Web uses an httpOnly cookie; native uses `expo-secure-store`.
**Why:** The needs are simple (phone/email + password, three roles), and an external auth provider would add cost and a dependency on a vendor outside India.
**Revisit if:** OTP login is added (phase 2). Then consider a provider, or WhatsApp authentication templates.

## ADR-009 · WhatsApp: each school's own number via Tech Provider + Embedded Signup; coexistence by default; inbox deferred
**Status:** Accepted · 2026-12-25 by the product owner. Supersedes v2 decisions 3 and 4. ADR-029 adds the implementation boundaries.
**Decision:**
- We register as a Meta Tech Provider. Each school connects its own WhatsApp account through Embedded Signup (v4), by default keeping its WhatsApp Business app on the same number (coexistence).
- We store a per-school business token, encrypted.
- The templates are created in each school's account.
- Each school pays Meta directly.
- Phase 1 has no in-app inbox: owners reply from the WhatsApp Business app.
**Why:** Meta's policy is one WhatsApp Business Account and number per business; a shared number sending for many businesses risks enforcement against all of them. Per-school numbers also give each school its own quality rating and messaging limit, and make inbound routing trivial (`phone_number_id` → school). See `docs/RESEARCH_NOTES.md` §1.
**Costs:**
- Meta business verification, App Review and access verification for our company, all of which take time. Start in week 1.
- Each school must add a payment method in Meta.
- The coexistence app must be opened at least every 13 days.
**Alternative:** a Multi-Partner Solution with an Indian Solution Partner (BSP), whose credit line spares schools from adding a card. Revisit if pilot schools struggle with Meta billing.

## ADR-010 · Files: S3 in production, local disk in dev/test
**Status:** Accepted
**Decision:** `@ds/integrations/storage` with drivers `s3` (AWS SDK v3, presigned URLs) and `local` (files under `.data/storage`, served by the API in dev only).
**Why:** It keeps local development and Codex runs free of cloud accounts and third-party S3 emulators.

## ADR-011 · Testing: Vitest against real Postgres; fakes for every external service
**Status:** Accepted
**Decision:**
- Vitest everywhere.
- Integration tests use the `driving_school_test` database, connect as `app_user`, and reset between files.
- External services have fake drivers.
- Web end-to-end tests with Playwright come in M9.
**Why:** RLS bugs can only be caught against a real database. Fakes keep tests offline, which also suits Codex's sandbox (network off by default).

## ADR-012 · Lint/format: Biome
**Status:** Accepted
**Decision:** Biome for lint and format across the monorepo. Expo's own lint (`npx expo lint`) may be added in `apps/app` if Expo requires it.
**Why:** One fast tool and one config file.

## ADR-013 · Hosting for the pilot: AWS Mumbai, simple shape
**Status:** Accepted. ADR-033 moves the web build to the same server and describes the deployment.
**Decision:**
- RDS PostgreSQL (automated backups, PITR).
- One EC2 instance running `api`, `worker` and Redis with Docker Compose behind Caddy (automatic TLS).
- S3 for files; the web build on S3 + CloudFront.
- Sentry for errors.
- Images built by GitHub Actions and pushed to ECR.
**Why:** It is the cheapest, simplest setup that still has managed backups and keeps data in India. Move to ECS Fargate + ElastiCache when one instance isn't enough.

## ADR-014 · Schedule generation rules (fixes v1 gaps)
**Status:** Accepted
**Decision:**
- Generate at most `remaining = lessons_total − ticked − future scheduled` sessions, within 7 working days, skipping `school_holidays`.
- `generated_for` + a unique index make it idempotent.
- A clash becomes `needs_attention` (outside the overlap constraint) for the owner to resolve.
- Ticking with no session today records the lesson with `session_id = null`.

## ADR-015 · Voided receipts are new files
**Status:** Accepted
**Decision:** A void adds a `receipt_files` row with `kind = void` and a new S3 key. The original file and hash are never changed.
**Why:** Receipts are financial records, and the stored hash must keep proving the original wasn't altered.

## ADR-016 · Undo covers the last lesson
**Status:** Accepted
**Decision:** Both `lesson_completed` and `course_completed` wait 60 s (`send_after`). Undoing the last tick re-activates the enrollment, restores sessions cancelled with `cancel_cause = course_completed`, and skips both messages.

## ADR-017 · Minors and DPDP consent
**Status:** Accepted
**Decision:** DOB is required. For students under 18 (computed on the admission date in IST), guardian name, guardian phone and `guardian_consent_at` are required before any WhatsApp template is sent. We act as data processor; schools are data fiduciaries.
**Why:** DPDP Rules require verifiable parental consent for children's data from May 2027, and 16–17-year-olds do enrol for gearless two-wheeler licences.
**Note:** this is engineering's reading. Get legal review of the consent wording and the Terms before launch.

## ADR-018 · Idempotent creates via client_request_id
**Status:** Accepted
**Decision:** Admission and payment requests carry a client-generated UUID. The database has a unique index `(school_id, client_request_id)`, and a repeat returns the original.
**Why:** Mobile networks in India drop requests. Without this, a retry would mean a duplicate payment and receipt number.

## ADR-019 · Prisma ORM instead of Drizzle
**Status:** Accepted · 2026-12-07 · supersedes ADR-003 (ORM part only)
**Decision:** The ORM is Prisma ORM (current major, v7), with these setup choices:
- the `prisma-client` generator with a custom output path;
- the `@prisma/adapter-pg` driver adapter;
- connection URLs in `prisma.config.ts`.

Everything else from ADR-003 stays: PostgreSQL, forced RLS, the `app_owner` / `app_user` / `app_admin` roles with per-role policies, no `BYPASSRLS`, and a transaction-local `app.school_id`.

How it fits:
- **Tenant context:** `withSchool()` = an interactive `$transaction(async tx => …)` that first runs `set_config('app.school_id', …, true)`. The raw clients are never exported.
- **Migrations:** created with `prisma migrate dev --create-only`, reviewed, then extended with hand-written SQL for RLS policies, `btree_gist`, the exclusion constraint, partial unique indexes, CHECK constraints and SECURITY DEFINER functions. They are applied with `prisma migrate deploy` everywhere except local resets.
- **Guard test:** a schema-guard test fails if a later migration drops any of those objects.
- **Raw SQL:** tagged `$queryRaw` for the receipt counter, fee report aggregates and free-slot search. `BigInt` results are converted to `number`.
- **Errors:** one mapper turns Postgres codes into app errors (`23P01` → `SLOT_TAKEN`, and so on).

**Why:** the team prefers Prisma (its familiar schema language, migrations and typed client).

**Known risks and their mitigations:**
1. A query outside `withSchool` sees zero rows, which makes for confusing bugs. Mitigation: no raw client is exported, and RLS tests exist.
2. Interactive transaction timeouts. Mitigation: keep transactions short, the outbox rule, and an explicit timeout for reports.
3. Prisma may generate DROPs for objects it can't model. Mitigation: review every migration, plus the schema-guard test.
4. Generic error codes from constraints. Mitigation: the error mapper, with tests.
5. Setup changes between Prisma versions. Mitigation: pin the major version and follow Prisma's upgrade guide.

**Revisit if:** the RLS transaction pattern causes performance problems under load.

---

## ADR-020 · Exact login lookup under forced row-level security

**Status** Accepted · 2026-12-13

PostgreSQL applies forced RLS to the table owner, including inside an owner-defined login function. Give `app_owner` a select policy on `users` that matches only the supplied email or phone. The `app_user` runtime can execute `auth_find_user(text)` before choosing a school. The function fixes its search path, uses schema-qualified references, and restores its transaction-local lookup value. The application role’s ordinary queries continue to require a school context. A database integration test covers both admin and school logins and a pre-existing lookup setting.

## ADR-021 · Authenticate school and platform sessions in their own database scope

**Status** Accepted · 2026-12-13

The shared password entry point uses ADR-020's exact lookup. A web admin receives a five-minute challenge. Enrolment becomes permanent when a valid six-digit authenticator code confirms the setup. Keep the secret encrypted with AES-256-GCM, limit guesses, and record the accepted 30-second time step to prevent reuse. Admin TOTP completion, refresh, logout and password change run under `/v1/admin/auth/*`. This permits access to null-school sessions with the existing platform role. The admin refresh cookie is restricted to that prefix. School accounts use `/v1/auth` and the authenticated school scope.

Issue a 15-minute access JWT and a rotating, authenticated refresh token with a 30-day absolute session lifetime. Store a keyed digest, verify live account/session state on protected requests, and revoke a single session on authentic refresh reuse. Bind device tokens to that session through a nullable composite foreign key. Logout on one phone preserves the other phone's session and token.

New owners and trainers replace temporary passwords using a five-minute, single-use ticket. Require 12–128 characters for new passwords and revoke prior sessions after a change. Provision a school, its first owner and their audit entries atomically. A school name edit on owner Home gives M2 a real tenant mutation. The subscription date includes its entire Kolkata day. Expiry or suspension makes tenant operations read-only while preserving reads, auth and permitted exports. Extending a date reactivates expiry. Lifting suspension requires an explicit status change.

Revisit if additional company clients need admin access, authentication moves to a provider, or a user-facing account recovery flow is introduced.

## ADR-022 · Book a daily course and reconcile school calendar changes

**Status** Accepted · 2026-12-20

Offer starts every 15 minutes within a Kolkata day. A school has working weekdays and holidays but no opening hours. Check the proposed dates in the seven-working-day window, including recurring commitments beyond already materialized bookings. Use the course duration and half-open intervals so consecutive classes can touch. Admission and trainer reassignment reject clashes atomically. During later generation, retain a conflict for review as in ADR-014. Reuse M2's school lock so competing admissions and calendar edits see committed decisions in sequence.

Reopen calendar cancellations in place. The unique generated date covers cancelled rows too. Release surplus automatic bookings before restoring earlier dates, respect the remaining lessons and preserve manual history. Keep the enrollment's trainer and its future classes consistent during reassignment. Block deactivation while active enrollments remain. Archiving a student with any payment history stops future scheduling. Require guardian consent independently of WhatsApp permission for a minor's admission.

Retain the strict M2 profile contract for installed clients. Use a separate owner Settings resource and a private local logo adapter under ADR-010. M3 adds SDK-matched `expo-image-picker` and `expo-crypto` for file selection and one UUID per admission form. Review these choices when schools need opening hours, vehicle schedules or production storage.

## ADR-023 · Keep admission retries safe across contact changes and deletion

**Status** Accepted · 2026-12-20

The open form freezes an uncertain submission until the API returns a definite outcome. It replays the same UUID and fields even if the slot has disappeared. A permanent deletion cascades to the enrollment, so preserve a school-scoped `admission_request` retirement event in the same transaction. Key it by the request UUID and store only the original two response IDs. Look up the live enrollment first and the event second while holding the school write lock. This preserves replay without storing a second copy of student details. Retain these events for as long as replay is supported.

Consent belongs to the contact that received it. A phone change clears the WhatsApp identifier and requires fresh confirmation to keep permission. A changed guardian needs separate confirmation for a minor. Profile edits preserve existing opt-outs.

## ADR-024 · Dated class times and reversible lesson ticks

**Status** Accepted · 2026-12-21

Keep the enrollment base time and audit each effective date so calendar regeneration preserves history and agreed moves. Use an actor-bound UUID audit receipt for replay and undo. Snapshot completion cancellations to restore exact classes, even after two lessons in one class. Owners explicitly override on the checklist with the same deadline. Regenerate synchronously for edits and nightly by enrollment. Persist fake push events alongside changes and isolate M4 message rows from future delivery.

## ADR-025 · Detect stale daily edits and reconcile exhausted push jobs

**Status** Accepted · 2026-12-22

The selected class can predate an edited slot. For a daily change the client must include the effective time returned by availability as `expectedSlot`. Compare it inside the school write lock after checking for a valid replay. Missing input fails validation. A changed time requires a refresh. Both callers ship in M4.

A retained failed BullMQ job prevents reusing its ID. During recovery, verify the job name and scoped IDs outside the database transaction and mark only the unchanged pending or stale claim failed. Keep the failed job available for inspection. A live attempt or a concurrent claim takes precedence.

## ADR-026 · Pipeline Prisma relation reads on the transaction connection

**Status** Accepted · 2026-12-22

Prisma 7.10.1 can submit several independent relation reads together even for a single awaited checklist query. This triggers the [Prisma adapter issue](https://github.com/prisma/orm/issues/30925) on a connection using the legacy pg queue. Enable [node-postgres pipelining](https://node-postgres.com/features/pipelining) in the shared PrismaPg configuration. Require the tested pg and @types/pg versions from 8.23.1 within major 8. Both versions were already locked.

PostgreSQL still executes statements in order on one connection. Continue awaiting tenant setup, locks and dependent operations individually. Keep the real two-school relation test and recheck pipelining, rollback and isolation before changing driver major versions.

## ADR-027 · Preserve the receipt as issued and replay the same financial intent

**Status** Accepted · 2026-12-22

Owners can record cash and UPI for an active or completed enrollment until the student is archived. Accept past dates through the current Kolkata day. Use the paid date for both the financial year and collection period. A prefix change leaves the school and year counter intact. After archive, preserve collections and permit corrections by void. Exclude archived and cancelled enrollments from Home outstanding.

Keep the two-ID admission response. Reuse the admission UUID for its optional first payment and issue separate UUIDs for subsequent payments. The enrollment and payment constraints are independent. On replay compare the payment origin, enrollment, amount, mode, date, optional reference and note. For a paid admission also compare the copied discount and course. Reject changes, including addition or omission of a first payment. Keep the original submission in the open form through an uncertain outcome. Only the owner triggers a retry.

A delayed render needs the same branding, names and figures that applied when the owner recorded payment. Store versioned immutable inputs and retain their logo. Calculate live balances from valid payments. Repeating a void with the same reason returns its existing file. A VOID copy records the original amounts and the reason and time of reversal. Leave unverifiable legacy inputs unavailable.

Use a claim UUID and time to fence each render attempt. Publish bytes with file ID, input digest and content digest atomically. On recovery validate an already published file against all three before adopting it. Sign only the inspected S3 version for one hour. A retained failed job is reconciled only against an unchanged pending claim. Record one owner-only fake alert after three attempts with exponential backoff starting at 30 seconds.

M5 writes consent-gated inspection rows only. Future senders must exclude historical M4 and M5 rows. Revisit this boundary when delivery is implemented and review retention before enabling real schools.

## ADR-028 · Reconcile collections from payments and expire private report files

**Status** Accepted · 2026-12-23

Use one owner reporting contract for months, Indian FY quarters and years. Aggregate valid payments by paid date regardless of student archive or PDF availability. List voids by the same date, separate from collections. Group by course ID with current names to avoid splitting renamed courses. Keep the receipt itself as issued under ADR-027.

A repeatable-read transaction gives each response or export consistent figures during concurrent payments and voids. The worker reads the whole period when it starts preparing the file. Label the report with this time. Keep only request and file metadata in the school-scoped outbox. A repeated client request UUID resolves to the same export. Allow authorized exports on read-only schools while keeping normal writes blocked.

Publish Excel and PDF privately with an identity and digest. Grant download links only to the owner on request and for at most the lesser of one hour and the remaining file lifetime. Remove export bytes after 24 hours, including the exact version in S3. Limit in-memory generation to 25,000 payments including voids and 16 MiB per export. Fail oversized requests without truncating the ledger. Revisit the renderer if pilot schools need larger reports or snapshots fixed at request time.

## ADR-029 · Bind each school to one verified WhatsApp sender and prove it before sending

**Status** Accepted · 2026-12-25

The product owner accepted ADR-009. We are the Tech Provider ourselves. Each school keeps its own WABA, number, token, templates and Meta bill.

**Assignment.** The signup attempt that verifies a WABA and phone number ID becomes the account's *generation*. Every message, callback and owner test names its generation. Nothing created for one number can be sent from another or change its status. Reconnecting the same WABA and number renews the token and keeps the generation and test proof. A different assignment gets a new generation and starts its checks again. A check constraint keeps synthetic and live identifiers apart, so a simulated account can't become a live sender.

**Finding the school.** A callback names only Meta's phone number ID. Verify the signature first. `whatsapp_find_school(text)` then follows ADR-020. It is a `SECURITY DEFINER` function owned by `app_owner` with a fixed search path. Its select policy matches only the exact transaction-local ID, which the function restores. It returns a school ID only for a verified account that isn't disconnected, and only `app_user` can execute it. Recheck the phone ID, WABA and generation inside `withSchool` before storing anything.

**Owner test.** Flow H asks for a test message before the account is connected, but no student template may be sent before then. The owner requests a phrase that is valid for ten minutes and sends it to the school's number from a different WhatsApp account. A signed inbound match allows one fixed reply to that sender. The delivered or read callback for that reply passes the test. There is no sixth template and no way to choose a recipient.

**Secrets.** Encrypt codes, PINs, tokens, phrases, reply recipients and callback payloads with AES-256-GCM. Derive the keys from `DATA_ENCRYPTION_KEY` and bind each value to its school, purpose and record. Erase it when the stage that needs it ends. Check constraints enforce this. Compare repeated requests by keyed digest.

**Delivery.** Meta has no idempotency key for sends. Save a dispatch marker before the call. A definite rejection may be retried. A timeout, or a crash after the marker, leaves the outcome uncertain. Never repeat such a send automatically. Wait for the signed callback that carries our message ID. Only new `m7_*` rows can be sent. M4 and M5 rows stay as history.

**Audit.** Audit every change to a connection's status, assignment, quality, billing or templates, including automated ones. Claims and check times are operational and are not audited.

**Costs:** The owner needs a second WhatsApp account for the test. An uncertain message may need a manual check. STOP is permanent for a student at that school until the product owner agrees an opt-in rule.

**Revisit if:** Meta offers an idempotency key for sends, or M8 needs a managed way to resolve uncertain or conflicting records.

## ADR-030 · Send pushes from an outbox to the phone's current user

**Status** Accepted · 2026-12-27

The product owner approved the M8 plan, including student names in a trainer's push. ADR-007 chose the Expo push service. This entry adds how we use it.

**Outbox.** A push event is saved with its change and sent after the commit by its own queue, so a slow answer never holds up the nightly schedule. The worker checks the recipient again just before sending: still active, still the student's trainer, not the person who made the change, and the school can still be used.

**Content.** A push passes through Expo, Google and Apple and can show on a locked screen. A trainer sees the student's name, date and time. An owner sees what needs attention. Nobody sees an amount, a phone number or a reason. A former trainer learns only that the schedule changed. The payload carries the kind of push, and the app picks the screen.

**Phones.** A token belongs to one sign-in. Signing out, a password change, a reset or a deactivation removes it, and a sign-in that ended gets nothing even if its row remains. When someone else signs in on the phone, the new sign-in takes the token over. The old row can sit in a school that RLS hides, so `device_token_release(text)` removes exactly that token. It follows ADR-020, only `app_user` may run it, and it returns nothing, so nobody learns that another school had the phone.

**Delivery.** Send at least once. If a worker stops after Expo accepted a push, the next one repeats it with the same tag, and the phone shows it once. WhatsApp is the opposite (ADR-029), because a repeated message costs money and reaches a student. An outage is tried three times. A refusal is final and goes to the failed jobs. Expo reports dead phones and wrong credentials later, so the tickets stay on the event until a check every 15 minutes has read their receipts, for at most a day.

**Expo's text.** Error messages can quote a phone's token. Keep only a short code. Give up waiting after ten seconds, because `expo-server-sdk` has no limit of its own.

**Builds.** Expo Go can't receive pushes on Android. The app loads the notification module only in an installed build that has an Expo project ID. Identifiers come from the environment through `app.config.ts`.

**Revisit if:** browsers need notifications, owners ask for quiet hours, or a school objects to names in a push.

## ADR-031 · Let an admin look at a school without any way to change it

**Status** Accepted · 2026-12-27

The product owner approved the rules: a reason, 30 minutes, and everything the owner sees.

**No owner login.** An admin never receives an owner's session or token. They keep their own sign-in with its authenticator check. While the API starts, it registers a second, read-only address for every owner route that reads: `/v1/admin/support/:viewId/owner/…`. It runs the same handler, so support sees what the owner sees, and new screens are included without extra work. `withPlatform()` stays inside `/v1/admin/*`.

**No way to write.** Routes that write are not copied. Any other method there answers `SUPPORT_READ_ONLY`. Each request also runs in a `READ ONLY` transaction, so PostgreSQL refuses a write or row lock in case a read route ever contains one. A read that needs two matching queries uses a repeatable-read snapshot instead of a lock. Answers say `readOnly: true`, which switches the buttons off.

**The audit entry is the permission.** Opening a view writes the admin, the school, the reason and the time to the audit log. Every request looks that entry up, so there is no view without a record. It counts only for that admin and that sign-in, for 30 minutes, until an end entry exists. No new table is needed. Lesson ticks already work this way (ADR-024).

**Exports.** An admin can't request an export or download one that the owner asked for.

**Revisit if:** support staff need different rights, owners should see who looked at their school, or audit entries are pruned within an hour.

## ADR-032 · Write logs and error reports that can't hold private data

**Status** Accepted · 2026-12-27

The product owner approved what Sentry may receive and how long our own log is kept.

**An error's text never leaves the process.** Texts from Prisma, Redis or a browser can quote a phone number, a query or a password, and no filter finds every name. We write the error's type, its short code and the places in our code. The line number shows which `throw` it was.

**A closed list of fields.** `monitor()` in `@ds/integrations/monitoring` is the only way to write a line or send a report. Every field has a fixed name and a pattern. A list of allowed fields can be proven, a list of forbidden words can't. Requests are logged with the pattern of their address (`/v1/owner/students/:id`), never the address itself.

**Two places with different rights.** Sentry stores data outside India. It gets the type, code and place, the kind of page or address, the version and a request number. Our own log in AWS Mumbai also has school, user and record ID and the visitor's internet address, because a break-in can't be investigated without them. It is kept for 400 days. The lawyer should confirm this period.

**Sentry collects nothing by itself.** Its package would send cookies, bodies, queries and local variables by default. We load none of its collectors, switch every kind off and drop each report that isn't ours. It stays off without a DSN and in tests. The same problem is sent once in ten minutes.

**Who notices what.** The API reports a queue whose oldest job waits longer than ten minutes, because a worker that stopped can't report itself. The worker reports the last failed try of a job and a WhatsApp connection that needs action. CloudWatch sends an email when an error appears in the log and when the worker's heartbeat stays away.

**Revisit if:** a problem can't be solved without more detail, or the lawyer asks for another period.

## ADR-033 · Deploy one server from one template with one button

**Status** Accepted · 2026-12-27

The product owner approved the template, the web pages on the same server, one staging environment, the button and the reset of the encryption key.

**One template.** `deploy/aws.yaml` (CloudFormation) lists every part of an environment. It takes one command, gives the same result every time, and can be reviewed and removed as a whole. Production comes from the same file. Only staging exists until M10.

**Web pages from the same server.** Caddy serves the web build. This replaces S3 + CloudFront from ADR-013 and saves a bucket, a CDN, a certificate in another region and several permissions. Web and API always have the same version. CloudFront can be put in front later.

**One button.** `.github/workflows/deploy.yml` starts only by hand, only from `main`, and only after CI passed. GitHub proves who it is with a short-lived token, and no AWS key is stored. Its role can upload images and name a version for one prepared command, nothing else. A version is the number of the deployment and the commit. Images are never overwritten.

**The server does the rest.** `deploy/server/driving-school.sh` travels inside the API image. It creates missing secrets, prepares and migrates the database, checks everything and only then replaces the running version. If the new one doesn't start, the previous one comes back. `pnpm rehearsal` runs the same script on one computer with stand-ins for AWS, and CI does that on every pull request.

**Secrets nobody sees.** The server creates and renews them. A new `DATA_ENCRYPTION_KEY` is refused while an admin or school still needs the old one. Changing it is a reset: admins pair their authenticator again. A tool that carries the data over must exist before the first real school connects WhatsApp.

**Narrow rights.** The database has no public address, and there is no SSH. The programs can't delete receipts. API and worker reach S3 with the server's own rights, so no key is stored for that either. The price is that a broken-into container could read this environment's secrets.

**Data outlives the environment.** Deleting the template keeps files, secrets, logs and a last database backup. The runbook removes them on purpose.

**What this doesn't give.** There is one server. A deployment interrupts visitors for a few seconds, and security updates may restart it on Sunday at 03:30. If the server breaks, a new one takes about 20 minutes. No data is on it.

**Migrations** must work with the version before them, because going back doesn't undo them.

**Revisit if:** one server is too small, a short break is no longer acceptable, or a second person deploys.

## Approved dependencies

Codex may use these without asking. Anything else needs approval and a new line here.

| Area | Packages |
| --- | --- |
| Tooling (dev) | typescript, turbo, @biomejs/biome, vitest, tsx, @types/node, dotenv-cli, esbuild |
| API | fastify, @fastify/cookie, @fastify/cors, @fastify/helmet, @fastify/rate-limit, fastify-type-provider-zod, zod, jose, @node-rs/argon2, otpauth, @sentry/node |
| DB | prisma (dev), @prisma/client, @prisma/adapter-pg, pg, @types/pg (dev), dotenv |
| Jobs | bullmq, ioredis |
| Worker | playwright (Chromium only), exceljs, expo-server-sdk, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner, @sentry/node (through `@ds/integrations`), pdf-parse (dev) |
| Shared | zod, date-fns, @date-fns/tz, libphonenumber-js |
| App | react, react-native, react-dom, react-native-web, expo and any `expo-*` package installed with `npx expo install`, expo-router, react-native-safe-area-context, react-native-screens, @tanstack/react-query, react-hook-form, @hookform/resolvers, @expo/vector-icons, @sentry/react-native |
| E2E (dev) | @playwright/test |
