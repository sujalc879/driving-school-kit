# M3: Set up a school and admit students into the owner schedule

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

An owner can set up the school on web or phone, create a course, add Suresh as a trainer and admit Ravi without taking a payment. The owner sees seven working days of 7:00 AM classes, can add a holiday and see the schedule refill, and cannot accidentally double-book Suresh or admit Ravi twice. A minor needs a guardian and recorded consent. Repeat the walkthrough below in a browser and on the physical Moto G54.

## Progress

- [x] (2026-12-20 20:51 IST) Confirmed a clean checkout, fast-forward synced main and created m3-school-setup at b027aef. Read AGENTS.md, docs/PLANS.md, the four project documents and the M0–M2 plans.
- [x] (2026-12-20 20:53 IST) Inspected the schema, seed, guards, app and verify-change instructions.
- [x] (2026-12-20 20:55 IST) Verified healthy PostgreSQL and Redis and a green M2 baseline with 99 passing tests.
- [x] (2026-12-20 21:03 IST) Wrote and reviewed `docs/plans/M3-school-setup.md`, the only file touched. Matched all seven scope items and five manual checks to the build guide.
- [x] (2026-12-20 21:12 IST) Owner approved the plan and decisions. Verified the local services and test database targets.
- [x] (2026-12-20 21:13 IST) Completed shared contracts and helpers in `packages/shared/{package.json,src/}` and moved `packages/db/seed/lessons.ts` there. Updated `packages/db/seed/demo.ts`.
- [x] (2026-12-20 21:17 IST) Implemented `apps/api/src/modules/owner/{common,fixtures,settings,courses,trainers}`, route registration, `packages/integrations/src/storage`, both manifests, `turbo.json` and `pnpm-lock.yaml`.
- [x] (2026-12-20 21:20 IST) Added `packages/db/src/{calendar,free-slots,schedule,index}.ts`, `packages/db/test/schedule.test.ts`, `packages/db/package.json`, `apps/api/src/modules/owner/{common,holidays,schedule,settings}` and API registration.
- [x] (2026-12-20 21:23 IST) Implemented `apps/api/src/modules/owner/{admissions,students,guards.test.ts}`, registered routes, and added `packages/db/src/{student-list,index}.ts`.
- [x] (2026-12-20 21:36 IST) Added owner routes in `apps/app/app/(owner)/`, `apps/app/src/{api,owner,ui/forms.tsx,auth/screens.test.ts}`, Expo dependencies in `apps/app/package.json` and the lockfile. Added payment history visibility in `packages/shared/src/contract/students.ts` and the student service. Checked the owner flow in Chrome and began physical Moto G54 checks.
- [x] (2026-12-20 21:43 IST) Completed Chrome and Moto G54 acceptance, `apps/api/tsconfig.build.json`, extra owner and DB regression tests, `README.md`, `docs/ARCHITECTURE.md`, ADR-022 in `docs/DECISIONS.md`, this plan, build and final verification. Reviewed the uncommitted change against the root rules.
- [x] (2026-12-20 21:53 IST) Review 1. Reset consent on identity changes in the student form, edit contract and service. Added app and API regressions. pnpm verify passed 124 tests.
- [x] (2026-12-20 21:53 IST) Review 2. Recorded only request and response IDs before the enrollment cascade and verified replay across two schools. pnpm verify passed 125 tests.
- [x] (2026-12-20 21:54 IST) Review 3. Retained an uncertain submission in the open form and tested replay after the chosen slot disappears, including a simulated slot conflict and a double press. pnpm verify passed 125 tests.
- [x] (2026-12-20 21:55 IST) Review 4. Counted scheduled bookings separately from unresolved clashes in generation, reconciliation, projection and reassignment. Added short-course and reassignment tests. pnpm verify passed 127 tests.
- [x] (2026-12-20 21:55 IST) Review 5. Settings now sends only changed fields and resets defaults to the returned school. Verified concurrent weekday changes survive an address edit and the next save. pnpm verify passed 128 tests.
- [x] (2026-12-20 21:56 IST) Review 6. Added a tenant-scoped reference check independent of the write guard. Tested plan expiry after staging with the real local store. pnpm verify passed 128 tests.
- [x] (2026-12-20 21:57 IST) Review 7. Added 25-row cursor pages with load controls for every owner list and picker. Student search waits 300 ms and uses a single FlatList. Rendered the screen with real query caching in a regression test. pnpm verify passed 129 tests.
- [x] (2026-12-20 23:34 IST) Retested on the physical Moto G54 with disposable services. Signed out of Expo Go after the walkthrough.
- [x] (2026-12-20 23:35 IST) Updated docs/ARCHITECTURE.md, ADR-023 and the ExecPlan with review evidence. All six build tasks passed. Removed temporary USB forwards, services and files. The normal PostgreSQL and Redis services remained healthy.
- [x] (2026-12-20 23:38 IST) The owner approved commit, push, a pull request and merge after all required checks pass. Rechecked the remote main at b027aef and ran pnpm verify again with 129 passing tests.

## Surprises & Discoveries

Rollback-only probes reproduced stale consent on profile edits, a deleted admission being recreated by replay, and a short course losing booking capacity to an unresolved conflict.

The M1 index `class_sessions_generated_date_key` applies to every non-null generated date, including cancelled rows. A second insert after removing a holiday would violate it. The M2 school write helper already takes `FOR UPDATE` on the school row. Use this ordering to protect admission, calendar changes and deactivation from racing one another.

The M2 client parses `schoolProfileSchema` as a strict object with only `name` and `readOnly`. Adding fields to its response would break that client. The M2 seed contained 25 ordered titles in `packages/db/seed/lessons.ts` and a holiday on 25 Dec 2026.

The Moto G54 was authorized over USB. The Android platform tools were available in the local Homebrew archive. pnpm needed the existing user store to link the workspace storage adapter.

The database suites truncate the same test tables. Serialized the DB test files while retaining concurrent transaction tests within each file.

The PostgreSQL driver emitted a deprecation warning for concurrent queries on one connection during nested Prisma reads. Reading related rows sequentially in the same transaction removed the warning in focused and workspace runs.

The normal API and Expo ports were already occupied. Kept both running and used temporary PostgreSQL 54339, Redis 63809, API 4103 and Metro 8083. Chrome showed a redundant 404 refetch after permanent deletion. The client now evicts the deleted resource and refreshes the others. A repeated browser run recorded zero 404s.

Fastify validates an absent DELETE payload as null. A strict optional object rejected legitimate deletes with 400. A nullish empty schema now allows requests without a body and rejects injected school identifiers.

The existing school, entity and entity ID index on audit_log can look up a retired admission by request UUID. The school write lock serializes retirement with replay. No schema change or reset is needed.

Dropping the first HTTP response after commit led straight to the saved profile on Android. To test the visible retry control deterministically, a temporary loopback adapter returned one 503 after observing the initial 201. Retry then returned 200. These fault simulations ran outside the repository.

## Decision Log

- The owner requested all seven review fixes. Keep the existing tenant boundary and the original admission response on replay. Request fresh affirmative permission for a changed contact. Retain only IDs for replay after deletion. Keep uncertain submissions in memory only.

The owner approved these decisions on 2026-12-20.

- **Owner scope.** Deliver Owner screens 2–6 and 8 for the M3 tasks. Include trainer-specific schedules and reassignment so the owner can clear a deactivation block. Keep Schedule read-only apart from changes through setup and admission. Pair move, cancel, change daily time and checklist override with the shared M4 class actions. M4 also owns nightly generation, on-demand regeneration, Home attention items and fake push events. M5 owns payments, receipts and production storage, M7 WhatsApp and M8 notification delivery. This stages flows A, D and L without sending, enqueuing or recording messages or pushes in M3.
- **Schedule.** Use the first seven eligible working dates starting at the later of the enrollment start and today in India. Skip elapsed starts, weekends configured as closed and holidays. Offer 15-minute start increments across the day, with the full class ending by midnight. There are no stored opening hours. Check the whole proposed run within the window, including recurring commitments whose dates have yet to be generated. Reject admission collisions with 409 `SLOT_TAKEN` under flow A. Later generation records `needs_attention` under flow D and ADR-014.
- **Calendar changes.** Apply changes prospectively. Reconcile automatic bookings to the earliest eligible dates, keeping moved classes and history intact. Use the existing holiday cancellation cause for school closures, including a closed weekday, and audit the specific source. Reopen eligible rows in place and retire surplus automatic tail bookings, even for short courses. This prevents an eighth class when reopening a day.
- **Students.** Require guardian details and affirmative guardian consent at admission for anyone under 18 on the admission day in India, independent of WhatsApp opt-in. Any payment history, including voids, requires archive. Archive ends active enrollments and cancels outstanding classes so they stop occupying slots. With no payments allow confirmed permanent deletion, including an explicit warning about lost progress. Preserve a minimal audit trail.
- **Compatibility and files.** Keep the M2 profile contract and share its name update logic with new Settings. Use the approved local storage driver for private logos in development and tests. Accept PNG or JPEG up to 512 KiB decoded. Keep uploads separate from profile edits. This avoids a new multipart dependency and keeps cloud work in M5.

- **Removal preview (2026-12-20).** Include `hasPaymentHistory` in the new owner-only student detail contract so the confirmation accurately describes the effect, including for void-only histories. Recheck inside the transaction.

## Outcomes & Retrospective

M3 implementation began on the approved branch. Each step below records its verification.

The implementation uses the existing schema. No reset of the development database is needed.

Step 1 passed 15 shared tests, 52 DB tests and full verification with 103 tests. Amount parsing, minor age boundaries, calendar rules and default lesson isolation have regression coverage.

Step 2 passed all 109 tests. The owner Settings GET assertion first received 404 and then passed with 200. Course snapshots, trainer reset and private file isolation now have local infrastructure for scheduling.

Step 3 passed 113 tests. Two concurrent runs scheduled 0 and 7 rows. Holiday removal restored the original IDs on a two-lesson course. A later conflict produced seven attention rows exactly once.

Step 4 passed 119 tests. Replays returned 201 and 200 with the same IDs. A competing slot returned 409. Archive retained all three receipt files for valid and voided payments. All owner routes denied trainers and read-only writes.

Step 5 passed 121 tests, then 123 after review added reassignment and changed-week coverage. The frozen lockfile check and all six builds passed. Chrome and the Moto G54 both exercised the five M3 acceptance behaviors. Temporary services, USB forwards, logo and test files were removed. Existing local services and development data were retained. No iOS device or hosted CI was used. Publication awaited owner approval at this stage.

All seven review fixes passed verification individually. Six additional tests and expanded assertions brought the suite to 129. The app retains an uncertain admission only for the lifetime of the form. Deletion keeps the request UUID and original IDs under the existing tenant audit policy. A confirmed expired plan no longer prevents staged logo cleanup. If both reference checks fail, retain the file and warn so a potentially live logo cannot be removed.

## Context and Orientation

`docs/BUILD_GUIDE.md`, “M3 · School setup (owner)”, scopes `docs/ARCHITECTURE.md`, “Key flows” A without payment or messages, D and L, and “Screens → Owner” 2–6 and 8. “Roles and permissions” and “J. Subscription expiry” give one owner per school access to its data. Trainers sign in by phone and cannot use these routes or see money. Expired and suspended schools can read and cannot save. Under “Data model (PostgreSQL)” and “Rules the schema enforces”, PostgreSQL row-level security (RLS) filters each transaction by school. Composite foreign keys include the school in each reference. The existing tables in `packages/db/prisma/schema.prisma` cover this milestone.

Follow root `AGENTS.md`, `apps/api/AGENTS.md`, `packages/db/AGENTS.md` and `apps/app/AGENTS.md`. Register feature routes in `apps/api/src/server.ts`. Reuse `apps/api/src/plugins/{auth,app-version,school-context,errors}.ts` for live sessions, role and version checks, rate limits, subscription enforcement and error envelopes. Use only `req.withSchool(tx => …)` with the session school and the supplied transaction. No owner route accepts tenant scope or invokes the platform role. `packages/db/src/{client,errors,index}.ts` provide scoped transactions and conflict detection. Keep raw SQL parameterized through tagged queries inside the DB package. Never log credentials, phone numbers, dates of birth or image data.

`packages/shared/src/contract/index.ts` exports Zod schemas for client and server. `packages/shared/src/{phone,time}.ts` supply Indian phone normalization and the injectable clock. Store timestamps in UTC, business dates in Asia/Kolkata (IST), and money in integer paise. Preserve the M2 owner routes in `apps/api/src/modules/owner/school-profile/`, `apps/app/app/(owner)/home.tsx` and the role guard in `apps/app/app/(owner)/_layout.tsx`. ADR-010, 011, 014, 017–019 and 021 in `docs/DECISIONS.md` cover files, offline tests, scheduling, consent, retries, Prisma and auth. `docs/RESEARCH_NOTES.md` §3 requires legal review of consent wording before launch.

## Plan of Work

**1. Shared rules.** Add `packages/shared/src/contract/{settings,courses,trainers,students,admissions,schedule}.ts`, re-export from the contract index, extend permissions in `packages/shared/src/contract/auth.ts` and errors in `packages/shared/src/errors.ts`. Use strict inputs, explicit output fields and types inferred from Zod. Move the seed titles to `packages/shared/src/lessons.ts` and point `packages/db/seed/demo.ts` at that single source. Add calendar, age, money and display helpers under `packages/shared/src/` and export through `packages/shared/package.json`. Reject invalid calendar dates, future birth dates, duplicate or empty weekdays, negative or overflowing amounts and fractional paise. Convert decimal text to paise by splitting digits. Use the server's business date for the age check, including the eighteenth birthday.

**2. Setup API.** For each feature use `apps/api/src/modules/owner/<feature>/{routes,service,schema}.ts` and adjacent `*.test.ts`. The schema file re-exports shared contracts. Declare owner permissions, validate every parameter, query and body, serialize through the response schema and pass the transaction to the service. Write audit entries atomically with the actor, entity ID, action, clock and allowlisted changes. Exclude personal details and secrets. Start with the failing Settings test below. Implement profile and prefix edits first, retaining the M2 prefix rules and leaving issued numbers alone. Add weekday writes in step 3 with reconciliation.

In `packages/integrations/src/storage/local.ts` implement an owner-only upload and read path through the API. Bound JSON size, validate canonical base64, signature, dimensions and type, reject arbitrary keys and generate unique paths under `schools/<session-school>/logos/`. Stage validated bytes privately outside any transaction after authorization. Publish only the database reference inside the guarded write with its audit row. On failure discard only the unreferenced new file. Clean obsolete files after commit, protecting the current reference. A read resolves the signed-in school's key inside the transaction and reads bytes after it closes. Fail closed for unsupported drivers. Wire the storage export and API workspace dependency in both package manifests and pass existing storage configuration only to server tasks in `turbo.json`.

Create and edit courses with a positive class length, integer fee and ordered, nonblank titles. Default to 30 minutes and 25 lessons. Save reordered sequences atomically from 1. Allow deactivation to hide a course from new admissions without changing enrolled students. For trainers limit every target to the trainer role. Normalize login phones, use M2 password rules and Argon2id hashing outside the transaction, lock and recheck the user before writing. Require first-login change on add and reset. Reset revokes all sessions, invalidates previous tickets and clears device tokens. Deactivation checks all active enrollments before disabling the account and revoking all sessions and tokens. A blocked attempt changes nothing.

**3. Calendar and schedule.** Place the reusable transaction-based generator and tagged availability query in `packages/db/src/{schedule,free-slots}.ts` and export them through `packages/db/src/index.ts` for API and future worker use. Share the same candidate dates, slot duration and half-open intervals (end touching next start is allowed) between the picker and Save. Use the course duration from the database. Check scheduled and completed intervals and project active recurring slots through the candidate dates, respecting remaining lessons, moves and cancellations. Do not assume that a blank day beyond the current window is free.

For an active enrollment lock school then enrollment, count ticked lessons and all future scheduled sessions including moved ones. Generate at most `max(0, lessonsTotal − ticked − futureScheduled)` new sessions on eligible dates within the window. Use the IST slot converted to UTC, retaining the original calendar date in `generated_for`. Skip dates already represented, including manual cancellations, absences and moved originals. Skip completed or cancelled enrollments. Do not advance progress for absence. Detect clashes before inserting and keep `no_trainer_overlap` as the final database guard. A clash aborts admission. During regeneration it creates a single `needs_attention` row for that date. For an unexpected exclusion failure roll back and retry regeneration in a fresh scoped transaction with a bounded retry. Audit each change once.

Implement `holidays`, `schedule` and the weekday portion of `settings`. Adding a dated holiday with a reason cancels affected upcoming classes by actual local date with `cancel_cause=holiday`. Reconcile unresolved conflicts on that date too. A reason edit alone leaves bookings alone. Removing the holiday restores eligible dates unless another closure applies. Before refilling, cancel only excess untouched automatic bookings with a distinct internal reason for window adjustment, making those rows eligible for reuse later. Retain original dates and movement metadata. Protect manual and completion cancellations. Recompute all affected active enrollments in a stable order, releasing obsolete slots before filling gaps. Batch reads and writes to stay within transaction timeouts. Audit every holiday and session mutation in the same transaction. Schedule reads use IST day or Monday–Sunday bounds, actual times, optional trainer and stable pagination. Hide cancelled sessions and label attention cases.

**4. Admissions and students.** Implement `admissions` and `students`. After the school write lock, look up the school's request UUID before any availability or duplicate-phone check. Return the stored IDs on replay. For a new request validate guardian fields, separate consent flags, active trainer and course, discount against current fee, start date and free slot. Reject a stale clash before commit. In one transaction create the student, enrollment with copied fee, discount, duration and lesson count, ordered lesson copies, sessions and audits. On a unique request conflict use `isClientRequestConflict` after rollback and re-read through a fresh scoped transaction. A different key on an existing normalized phone gets `ALREADY_EXISTS`. Create no payment, receipt, message or job.

Support search by name or normalized phone, course, trainer, enrollment status, archive and balance-due filters. Compute balance from copied fee less discount and valid payments only. Return details, consent status, enrollments and checklists. Stamp consent transitions on the server, preserve unchanged timestamps and never clear an existing opt-out through a profile edit. Reassign an active enrollment only to a free, active trainer in the same school. Update the enrollment and future pending sessions together, preserve past attribution and roll back on conflict. For deletion, lock and check payments across every enrollment, then archive or hard-delete as decided above. Capture audit rows for every affected enrollment and session before cascading deletion.

**5. Owner app and evidence.** Check the installed Expo major and read its matching versioned docs and relevant links from the Expo index per `apps/app/AGENTS.md` before using Expo APIs. Extend `apps/app/src/api/client.ts` for PUT and DELETE and add feature hooks under `apps/app/src/api/hooks/`. Reuse the M2 authenticated client. Add links from Home into `apps/app/app/(owner)/{settings,courses,trainers,students}/` and `apps/app/app/(owner)/schedule.tsx`. Replace the unconditional empty-classes text with an accurate link or count. Provide profile/logo preview, weekdays, holiday controls, course lesson add/remove/edit/reorder, trainer actions and schedule links, student filters, profile, Call, consent, progress and explicit archive/delete confirmation. Show a day/week grid on wide screens and a navigable day list on phones.

Add student opens one shared-schema form. Prefill course fee and count, show discount and due, refresh availability when course, trainer or date changes, clear stale selections and ignore stale responses. Generate one UUID on open, lock submission immediately, reuse it on retries and retain entered values after a failure. Refresh the slot list on 409. Invalidate affected lists, detail, settings and schedule caches after success. Use accessible English controls with 48 px targets, 16 px body text, high contrast, explicit status labels and loading, offline, empty, error and read-only states. Retry safe reads three times with backoff. Do not queue offline writes.

**Review revision, 20 Dec 2026.** The owner requested seven fixes after the original acceptance. Amend the contact permission contract in `packages/shared/src/contract/students.ts`, the student and admission services and tests in `apps/api/src/modules/owner/`, and the corresponding owner forms. Reuse the tenant audit index to protect deletion replay. Keep unresolved markers separate from booked lessons across `packages/db/src/{calendar,schedule,free-slots}.ts` and reassignment. Test failed logo publication in `settings/settings.test.ts`. Exercise partial settings edits, cursor navigation and debounce in `apps/app/src/owner/{settings,pagination}.test.ts`. Record replay and consent decisions in ADR-023.

Update `docs/ARCHITECTURE.md` with implemented behavior and append ADR-022 in `docs/DECISIONS.md` for the approved scheduling and lifecycle choices. Keep existing decisions intact. Update `README.md` for setup and verification. After each step run focused tests and `pnpm verify`, review the diff against every root Code Review Rule, and update the living sections with timestamps, touched files and observations. Append a dated revision note for any change of direction. Keep changes local until owner approval. Follow the approval recorded in Progress for publication and merge.

## Concrete Steps

Run from the repository root on `m3-school-setup` with Node 26.14.0 and pnpm 9.15.9. Implementation starts only after approval. Preserve the ignored `.env` and existing keys. Check that all three test URLs target local `driving_school_test`. Use fake WhatsApp and push, local storage and separate temporary directories for storage tests.

```sh
git status -sb
node -v
pnpm -v
docker compose ps
pnpm install --frozen-lockfile
pnpm db:migrate -- --test
pnpm verify
```

Expect healthy PostgreSQL and Redis, no outstanding test migrations and all 99 baseline tests passing. If stopped, use `docker compose up -d --wait`. After step 1 run `pnpm --filter @ds/shared test` and `pnpm --filter @ds/db test`. In step 2 run `pnpm --filter @ds/api test src/modules/owner/settings` before registering the route, then again afterwards. Expect the new GET assertion to change from 404 to 200. Run `pnpm --filter @ds/integrations test` and `pnpm --filter @ds/api test src/modules/owner` for setup. In step 3 add `pnpm --filter @ds/db test test/schedule.test.ts` and rerun the owner suite. For step 4 run the owner suite plus `pnpm --filter @ds/api test src/modules/auth`. Each suite must pass its named cases below. Run `pnpm verify` after each completed step.

For step 5 run the following after reviewing the SDK 58 docs. Expect compatible modules, passing client tests, a successful web export, six successful workspace tasks per verification stage and no whitespace errors.

```sh
(cd apps/app && npx expo install expo-image-picker expo-crypto)
pnpm --filter @ds/app test
pnpm build
pnpm verify
git diff --check
git status --short
```

Use a fresh PostgreSQL instance for manual acceptance, including any reset verification. Run the following from the root in a dedicated shell. The separate container uses temporary storage and a loopback port distinct from Compose. If startup fails, stop here. Wait for the readiness command to print 1. The shell function redirects only these child processes and never prints connection strings.

```sh
m3_container=$(docker run --rm -d -p 127.0.0.1:54339:5432 \
  --tmpfs /var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
docker exec "$m3_container" psql -U postgres -d driving_school -Atc 'SELECT 1'
m3_disposable() {
  docker port "$m3_container" 5432/tcp | grep -qx '127.0.0.1:54339' || return 1
  node --env-file=.env --input-type=module -e '
    import { spawnSync } from "node:child_process"
    for (const key of ["DATABASE_URL","DATABASE_ADMIN_URL","DATABASE_MIGRATE_URL","SHADOW_DATABASE_URL"]) {
      const url = new URL(process.env[key])
      url.hostname = "127.0.0.1"
      url.port = "54339"
      process.env[key] = url.href
    }
    process.exit(spawnSync("pnpm", process.argv.slice(1), {stdio:"inherit"}).status ?? 1)
  ' "$@"
}
m3_disposable db:migrate
m3_disposable db:seed
m3_logo_dir=$(mktemp -d)
NODE_ENV=development CLOCK_OVERRIDE=2027-01-04T06:00:00+05:30 \
  EXPO_PUBLIC_API_URL=http://localhost:4000 APP_URL=http://localhost:8081 \
  STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$m3_logo_dir" m3_disposable dev
```

Expect migrations applied, two demo schools seeded and Expo serving the web app at `http://localhost:8081`. Keep seed credentials private. From a second terminal run `adb devices` and, with only the authorized Moto G54 connected, `adb reverse tcp:4000 tcp:4000`. Scan the LAN QR in SDK-compatible Expo Go on the same Wi-Fi. If the installed client lacks a necessary native module, use an SDK-matched development build. Verify the actual device and record any unobserved check as pending.

## Validation and Acceptance

**Automated checks.** Use Vitest and `buildApp().inject()` with a valid version and authenticated sessions. Test real PostgreSQL as `app_user` through scoped transactions, isolated fixtures and local Redis. Restore `setTestNow(null)` after each case. No external services or real contact details. The tests below cover the following behaviors.

| Test | Observable result |
| --- | --- |
| `reads only the signed-in owner's settings` | Before implementation a valid owner GET /v1/owner/settings returns 404. Afterwards it returns 200 with that school's profile and weekdays. The M2 profile response stays unchanged. |
| `guards every owner setup route` | Table-drive every method below with success, malformed input, missing auth, wrong role, injected tenant scope, foreign references and separate school data. Expect 400, 401, 403 or 404 as applicable. Lists and aggregates exclude school B. Expired and suspended schools retain reads and all writes return 403 SCHOOL_READ_ONLY with unchanged data and audit. |
| `publishes only valid private school logos` | Reject bad, oversized or mismatched images and user-supplied paths. A failed replacement retains the old logo. Only the owning school can read its bytes. |
| `copies 25 lessons and freezes the enrollment terms` | Course edits reorder future copies only. Existing fee, duration, titles and sequence survive. Invalid discount, inactive targets and empty lessons fail. |
| `revokes trainer access and blocks deactivation with active students` | Test edit, normalized duplicate login, mandatory change, stale ticket, reset, rejected deactivation, reassignment clash and success, then immediate access and refresh denial across devices and token removal. No money reaches a trainer. |
| `generates seven eligible dates once and caps remaining lessons` | Test IST midnight, future start, elapsed time, nonstandard week, holidays, two lessons left, booked and moved sessions, absence, manual cancellation, inactive enrollment, clash and concurrent rerun. Verify exact UTC intervals, stable identities and audit counts. |
| `restores a holiday without duplicating a date or exceeding the cap` | Add, edit, remove, add again and change weekdays. Check holiday cause, replacement tail, reopening with a two-lesson cap, moves, other closures, unaffected history and a clash becoming needs_attention. |
| `admits once under retries and competing slot requests` | Parallel same-key requests yield 201 then 200 with identical IDs and one student, enrollment, lesson set, schedule and audit set. The same key works independently at another school. Different keys racing one slot yield one success and one 409 with no partial data. Test adjacent times, unequal lengths, one busy later date, a future recurring conflict and rollback on forced audit failure. No payment, receipt counter, receipt file or message changes. |
| `requires guardian consent through the day before the eighteenth birthday` | Missing DOB or any required guardian field fails even without WhatsApp opt-in. Check the birthday boundary in IST, normalized student and guardian phones, timestamps, opt-out preservation and duplicate phones per school. |
| `archives payment history and audits unpaid deletion` | Valid and void-only payment histories both survive archive with receipts unchanged. Voids do not reduce balance. Unpaid deletion frees the slot and removes dependent records. Verify every affected audit entry and rollback on failure. |
| `keeps one admission UUID and refreshes stale availability` | Client tests cover double-tap, uncertain response and retry, changed picker inputs, field errors, read-only state, cache refresh, list filters, day/week navigation and blocked role links. |

**Review regression checks.** In the disposable school use more than 25 synthetic students. Load a second page and search by name and phone. Edit a consenting minor’s phone and guardian and verify the checkboxes clear, the guardian is required again and WhatsApp stays off. Keep Settings open on one client, change weekdays on another and save an address on the first. Verify both edits persist. Use the admission and settings test suites to reproduce an uncertain result, replay after deletion and plan expiry between staging and publication. Run the short-course DB test with a clash on the first day and verify two bookings and a single unresolved marker after repeated generation.

**Browser and Moto G54.** Sign in with `owner1@example.test` and the fresh seed password printed locally for the demo accounts. Use `owner2@example.test` in a separate browser to check isolation. Use synthetic phone numbers from the reserved project fixture range only. In Settings save “M3 Motor School”, a test address, `99999 80001`, prefix `M3`, a small PNG and Monday–Saturday. Reload both clients and verify persistence. The other school must remain unchanged.

**Course, trainer and seven working days.** Create “City driving”, ₹6,500, 30 minutes. Check the 25 defaults, edit a title and reorder two lessons. Create Suresh with `99999 80002` and a locally generated temporary password. On the Moto open Students → Add student, enter Ravi, `99999 80003`, DOB `2000-06-15`, this course, ₹500 discount, Suresh, start `2027-01-04` and 7:00 AM. Leave optional WhatsApp consent off. Expect ₹6,000 due and no payment controls.

**Double Save.** Tap Save twice quickly on that form. Search Ravi after reloading. Expect one student, one active enrollment and one copied 25-lesson checklist. In Suresh's Schedule check 7:00–7:30 AM on 04–09 and 11 Jan 2027, with Sunday 10 Jan skipped. Check both weeks on web and navigate individual days on the phone. Editing the course now must leave Ravi's checklist unchanged.

**Busy slot and minor.** Start a second admission for Meera, `99999 80004`, same course, date and Suresh. Expect 7:00 AM absent and 7:30 AM available. Choose 7:30 AM. Enter DOB `2009-06-15` (17 at the fixed clock). Save without guardian details and again without consent. Both attempts must show required fields and create nothing. Enter “Demo Guardian”, `99999 80005` and confirm guardian consent. Save succeeds with an independent consent status.

**Holiday.** Add 06 Jan 2027 with reason “School closed”. Ravi disappears on the 6th and gains 12 Jan at 7:00 AM. The count stays seven. Remove the holiday and confirm the 6th returns once, with no surplus booking on the 12th. Check trainer and course filters, Call without placing a call, and the active-student deactivation block. In the disposable instance confirm deleting unpaid Meera frees 7:30 AM and removing paid Aarav Demo archives him. Record web and Moto observations separately without credentials.

## Idempotence and Recovery

Tests and reviewed migration deploys are repeatable. While the form is open, use Retry admission to resend the same payload and UUID. After leaving the form, search for the student before attempting a fresh admission. Reload before repeating other mutations. Failed database operations roll back their audits and related writes. After an interrupted upload reconcile unreferenced private files against committed keys. Never remove the current logo. Use a fresh disposable instance to repeat destructive manual checks. Stop development processes with Ctrl-C, remove only a USB mapping added for this run with `adb reverse --remove tcp:4000`, then run `docker stop "$m3_container"` in the original shell. Discard only that run's temporary logo folder. Preserve the normal Compose volume, development data and keys.

No migration is planned. If one becomes necessary, update this plan first, review its SQL for preserved policies, indexes, checks, functions and overlap protection, then run `pnpm db:generate` and `m3_disposable db:reset` twice on the verified isolated instance before the walkthrough. Never use a bare reset against the working database. Run the schema guard, RLS suite and full verification. Repair applied migrations with a forward migration, retain backups and never edit applied SQL.

## Artifacts and Notes

The starting `HEAD`, `main` and `origin/main` all resolved to `b027aef`. Both Compose services were healthy. On Node 26.14.0 and pnpm 9.15.9, baseline `pnpm verify` passed lint, six typechecks and 99 tests (DB 52, API 22, shared 11, app 12, worker 2). Integrations had no tests. The first new Settings test received 404 instead of 200. The same test passed after registration. Concurrent admission requests returned the same student and enrollment IDs under 201 and 200. No identifying values are needed in this log.

Review verification on 20 Dec 2026

```text
pnpm verify    Biome 182 files, six successful typechecks
Vitest         DB 57, API 38, shared 15, app 16, worker 2, integrations 1
Total          129 passed
pnpm build     six successful tasks, Expo web exported to dist
```

Expo reported a forced exit after completing the web export. The build command returned zero. Hosted checks run on the pull request after publication.

Initial acceptance evidence on 20 Dec 2026

```text
pnpm verify    Biome 180 files, six successful typechecks
Vitest         DB 56, API 35, shared 15, app 14, worker 2, integrations 1
Total          123 passed
pnpm build     six successful tasks, Expo web exported to dist
```

Chrome persisted the school profile, private logo and reordered 25-lesson course, created Suresh and checked the second school's isolation. The second school completed admission, double Save, slot exclusion, guardian validation and the holiday cycle. The first week showed six Ravi bookings, then five on closure, then six on reopening. The second week went from one to two to one. The trainer deactivation block returned 409. Confirmed deletion for unpaid Meera and archive for paid Aarav preserved the expected lists.

The USB-connected physical Moto G54 5G ran Expo Go 58.0.6. Double Save produced one searchable Ravi with ₹6,000 due and 0 of 25 lessons completed. Suresh's day view showed Ravi at 7:00 AM on 04–09 and 11 Jan 2027. Sunday 10 Jan was empty. The second picker omitted 7:00 AM. Save showed three required guardian fields for Meera, age 17. Adding the details and consent produced a 7:30 AM enrollment. Holiday creation cleared 06 Jan and added 12 Jan. Removal restored both students on 06 Jan. Signed out on the phone.

Physical Moto G54 review retest on 20 Dec 2026 used the isolated PostgreSQL and Redis instances, a local API and Expo Go over USB. With 29 students the second page loaded and searching for Ravi returned one result. Editing a minor cleared both checkboxes and blocked Save until guardian consent was renewed. WhatsApp remained off. The 7:00 AM and 7:30 AM occupied slots were absent from the next picker. A double tap on Retry after the simulated 503 returned the saved 8:00 AM admission. Each test admission had one enrollment, 25 lessons and seven sessions. After phone deletion of the unpaid fixture, a service replay returned its IDs and a phone search still found no record.

A separate change to weekdays survived an address save from a stale phone form. Restoring Saturday on the phone worked. The 06 Jan holiday moved the tail to 12 Jan for all four Suresh enrollments. Removing it restored 06 Jan on the filtered phone schedule and the original seven dates in PostgreSQL. The expiry race and short-course clash were exercised automatically against real PostgreSQL.

The review found no new platform access, raw Prisma client, unsafe SQL, tenant input, migration, production payment mutation, receipt overwrite, trainer money fields, external calls in transactions, message send, hardcoded credential or new environment variable. All owner mutations use the guarded transaction. File operations occur outside it. Money and date behavior were checked against the shared helpers. No schema change required reset verification.

The stale-slot check should return HTTP 409 with this body.

```json
{"error":{"code":"SLOT_TAKEN","message":"The trainer already has a class at this time","details":{}}}
```

## Interfaces and Dependencies

All paths below are relative to `/v1/owner`. Require a live owner session, `X-App-Version` and strict shared contracts. IDs and `clientRequestId` are UUID strings. Map the latter to `enrollments.client_request_id`. Dates are `YYYY-MM-DD`, local time is `HH:mm`, instants are ISO UTC strings. Lists accept optional `cursor` and `limit` (25 by default, maximum 100) and return `Page<T> = {items:T[],nextCursor:string|null}`. PATCH bodies accept a nonempty subset of editable fields. Unspecified successes return 200. Retain the M2 error envelope and add `TRAINER_HAS_ACTIVE_STUDENTS` (409) to `@ds/shared/errors`.

| Method and path | Request → result |
| --- | --- |
| GET /settings, PATCH /settings | Read or edit `{name,address,phone,receiptPrefix,workingDays}` → same fields plus `{hasLogo,readOnly,today}`. Address and phone are nullable. Weekdays are unique integers 1 (Monday) through 7. |
| GET /settings/logo, PUT /settings/logo, DELETE /settings/logo | GET → `Logo = {mimeType:"image/png" or "image/jpeg",base64:string}` or 404. PUT Logo and DELETE → 204. |
| GET /holidays, POST /holidays, PATCH /holidays/:id, DELETE /holidays/:id | GET → Page of `{id,date,reason}`. POST `{date,reason}` → 201 holiday. PATCH `{reason}` → holiday. DELETE → 204. Change dates by removing and adding. |
| GET /courses, GET /courses/:id, POST /courses, PATCH /courses/:id | `Course = {id,name,feePaise,classMinutes,isActive,lessons:string[]}`. GET → Page of Course or one Course. POST excludes id and defaults classMinutes, isActive and lessons → 201 Course. PATCH excludes id → Course. |
| GET /trainers, POST /trainers, PATCH /trainers/:id | GET → Page of `Trainer = {id,name,phone,isActive,activeEnrollmentCount}`. POST `{name,phone,temporaryPassword}` → 201 Trainer. PATCH name or phone → Trainer. |
| POST /trainers/:id/reset-password, POST /trainers/:id/deactivate | `{temporaryPassword}` or `{}` respectively → 204. |
| GET /free-slots | Query `{trainerId,courseId,startDate}` → `{dates:string[],slotStarts:string[]}` for the candidate run. |
| POST /admissions | `{clientRequestId,student:StudentInput,courseId,trainerId,startDate,slotStart,discountPaise}` → 201 `{studentId,enrollmentId}` or 200 identical replay. No payment input. |
| GET /students, GET /students/:id, PATCH /students/:id, DELETE /students/:id | List filters `q,courseId,trainerId,status,archived,balanceDue` → Page of StudentSummary. Detail and edits of StudentEdit → StudentDetail. DELETE → `{outcome:"archived" or "deleted"}`. |
| PATCH /enrollments/:id/trainer | `{trainerId}` → `{enrollmentId,trainerId}`. |
| GET /schedule | Query `{date,view:"day" or "week",trainerId?}` → Page of `{id,enrollmentId,studentId,studentName,trainerId,trainerName,startsAt,endsAt,status}`. |

`StudentInput` contains `name,phone,dob,whatsappOptIn`, optional nullable `address,guardianName,guardianPhone` and optional boolean `guardianConsent`. `StudentEdit` accepts a nonempty partial StudentInput and optional literal-true `confirmNewPhone` and `confirmNewGuardian` for fresh permissions on changed contacts. `StudentSummary` contains `id,name,phone,archivedAt,balancePaise`. `StudentDetail` adds `hasPaymentHistory,dob,address,guardianName,guardianPhone,guardianConsentAt,whatsappOptIn,optInAt,optedOutAt,enrollments`. Each enrollment exposes `id,courseId,courseName,trainerId,trainerName,status,startDate,slotStart,slotMinutes,feePaise,discountPaise,balancePaise,lessons` with `{seq,title,completedAt}` per lesson. Missing timestamps are null. Normalize all phone fields with `normalizeIndianPhone(input: string): string`.

Public functions and types follow. The API passes the authenticated actor and clock to the database helpers. A future scheduled job can pass a null actor.

```ts
// @ds/shared
const defaultLessons: readonly string[]
function parsePaise(input: string): number
function formatINR(paise: number): string
function formatDate(date: string): string
function formatTime(instant: string): string
function isMinor(dob: string, admissionDate: string): boolean
function workingDates(from: string, weekdays: readonly number[], holidays: readonly string[], count: number): string[]

// @ds/db
type GenerationResult = { scheduled: number; needsAttention: number }
type SlotQuery = { trainerId: string; courseId: string; startDate: string }
function freeSlots(tx: Tx, query: SlotQuery, at: Date): Promise<{ dates: string[]; slotStarts: string[] }>
function generateSessions(tx: Tx, enrollmentId: string, mode: "admission" | "regenerate", actorId: string | null, at: Date): Promise<GenerationResult>
function reconcileCalendar(tx: Tx, actorId: string, at: Date): Promise<void>

// @ds/integrations/storage
type LogoStore = {
  put(key: string, bytes: Uint8Array): Promise<void>
  get(key: string): Promise<Uint8Array>
  remove(key: string): Promise<void>
}
function createLocalLogoStore(directory: string): LogoStore
```

Expose the shared root entry point in `packages/shared/package.json` and the storage subpath in `packages/integrations/package.json`. The API adds `@ds/integrations` via `workspace:*`. The app adds approved `expo-image-picker` for native and web logo selection and `expo-crypto` for UUIDs via Expo's installer. Update `pnpm-lock.yaml` with the manifests. No unapproved dependency, table, column, new environment variable or worker change is anticipated. Reuse `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR`, existing auth and database settings, `CLOCK_OVERRIDE`, `APP_URL` and `EXPO_PUBLIC_API_URL`. Keep credentials out of source, logs and plan evidence.


Revision on 20 Dec 2026. The owner approved the M3 decisions. The manual exercise used separate service ports to protect live development work. Added the payment-history flag to distinguish archive from permanent deletion, and fixed the delete refetch and PostgreSQL warnings found in acceptance. The final build and verification include the changes.
