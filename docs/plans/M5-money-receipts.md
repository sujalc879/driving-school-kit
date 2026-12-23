# M5: Record payments and issue receipts

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

An owner can record cash or UPI at admission or later, see the balance immediately, and download or share a numbered PDF. A lost response can be retried without taking a second payment. Voiding a mistake restores the balance and issues a separate VOID copy while preserving the original. Owner Home shows today's collection, this month's collection and outstanding fees. Trainers see none of this financial data.

The proof is a ₹2,000 cash payment for Ravi, a readable branded receipt numbered `TMS/2026-27/0001`, a rejected overpayment, a reversal with the original bytes intact and a successful retry on a weak connection. No payment gateway, GST invoice, fee report, external message or real push is part of this milestone.

## Progress

- [x] (2026-12-22 19:55 IST) Verified the clean M4 checkout, fetched origin/main, fast-forwarded main and created m5-money-receipts at 06bfd47. All three revisions matched.
- [x] (2026-12-22 19:57 IST) Read the project and package instructions, four project documents, docs/PLANS.md, prior plans and the three repository skills. Started existing Compose services without recreating them. Verified local driving_school_test targets and ran pnpm verify with fakes. All 182 tests passed.
- [x] (2026-12-22 20:03 IST) Wrote and checked `docs/plans/M5-money-receipts.md` against all twelve required headings, the five M5 acceptance checks, shell syntax and the source files. This is the only new file.
- [x] (2026-12-22 20:07 IST) Received explicit approval to implement all eight steps in this fresh thread on m5-money-receipts at 06bfd47. Verified only this untracked plan was present. Started Step 1.
- [x] (2026-12-22 20:16 IST) Step 1. Updated packages/shared/src/{receipts,receipts.test,index,errors,contract/{index,auth,admissions,payments}}.ts. Shared 18 passed. pnpm verify passed all 185 tests. Seeded the M4 upgrade fixture on a newly created loopback pair at 54339 and 63809.
- [x] (2026-12-22 20:19 IST) Step 2. Updated packages/db/prisma/{schema.prisma,migrations/20261222144635_m5_money_receipts/migration.sql}, seed/{demo,m5}.ts and test/{rls,schema-guard}.test.ts. 43 focused checks and 188 full tests passed. An M4 upgrade and two reseeds preserved counts and counters. A separate empty pair deployed all six migrations and passed inspect-demo. Both pairs stopped.
- [x] (2026-12-22 20:23 IST) Step 3. Added apps/api/src/modules/owner/payments/{routes,schema,queries,service,messages,payments.test}.ts and messages/gate.ts. Updated ticks/{messages,ticks.test}.ts, owner/guards.test.ts and src/server.ts. Initial 404 became 201. Six focused tests and 193 full tests passed. Concurrent requests numbered 1–20, independent school 1, rollback then 21. Verified prefix, FY, archive, void, duplicate and overpayment races.
- [x] (2026-12-22 20:23 IST) Step 4. Updated apps/api/src/modules/owner/{admissions, payments, guards.test.ts, push.test.ts}, ticks/ticks.test.ts and class-actions/actions.test.ts. 41 focused and 195 full tests passed. Paid, unpaid and retired admission replays, financial conflicts, slot clashes, assignment push, skip reasons, voids, discounts, archive and sums above int32 covered.
- [x] (2026-12-22 20:26 IST) Step 5. Updated packages/integrations/{package.json,src/storage/*}, apps/api/src/modules/owner/settings/{logo,service,settings.test}.ts, apps/worker/{package.json,assets/fonts/*,src/receipts/{template,pdf,pdf.test}.ts}, CI and pnpm-lock.yaml. 9 storage, 4 Chromium PDF and 4 Settings checks passed. All 208 tests passed. Checked six Noto files and both licenses by SHA-256. S3 remained mocked.
- [x] (2026-12-22 20:27 IST) Step 6. Updated apps/api/src/{plugins/{school-context,after-commit},modules/owner/{push.test,guards.test,payments/*}}, apps/worker/src/{receipts/{queue,jobs,jobs.test,sweep},index,push,schedule,paging,heartbeat.test}.ts, integrations/src/push/fake.ts and turbo.json. 13 focused API and 33 worker tests passed. pnpm verify passed 227 tests including duplicate schedulers, claim takeover, publication before transaction failure, hash mismatch, dead letters, fake alerts, expired reads and cross-school downloads.
- [x] (2026-12-22 20:28 IST) Step 7. Updated apps/app/{app.json,package.json,app/(owner)/{home,students/{new,[id]},payments/[enrollmentId]}.tsx,src/{api/hooks/payments.ts,auth/screens.test.ts,owner/{student-form,payment-fields,payment-form,payment-history,receipt-file*,payments.test,admission.test}.*}} and pnpm-lock.yaml. 38 app tests, pnpm build including web export, and pnpm verify with 235 tests passed. Confirmed Expo 58.1.1 and read versioned SDK reference, sharing, file system, router, crypto and llms.txt before app edits.
- [x] (2026-12-23 19:30 IST) Step 8. Resumed after interruption. Verified local test URLs again and started existing Compose services without recreating them. Reviewed paid admission replay and transient payment-read errors, added regression checks, and corrected empty conditional text in src/owner/holidays.tsx. Six focused app tests passed.
- [x] (2026-12-23 19:31 IST) Step 8. Completed independent web walkthrough on 8084. Reviewed API, app, worker and storage changes. Updated README, architecture and ADR-027. The 22 focused API, 33 worker and 9 storage tests passed.
- [x] (2026-12-23 19:39 IST) Step 8. Ran the separate DrivingSchoolTest walkthrough through scripts/android-emulator.sh on emulator-5580. Updated docs/ANDROID.md. Added midnight IST and pagination checks to apps/api/src/modules/owner/payments/payments.test.ts. All nine payment API tests passed.
- [x] (2026-12-23 19:42 IST) Step 8. Reviewed historical files. Added regression checks in apps/api/src/modules/owner/payments/payments.test.ts and apps/app/src/owner/payments.test.ts. Corrected queries.ts in the API and apps/app/src/owner/payment-form.tsx. All 10 payment API, 7 payment screen and 9 storage tests passed.
- [x] (2026-12-23 19:43 IST) Step 8 complete. Updated README.md, docs/{ANDROID,ARCHITECTURE,DECISIONS}.md, docs/plans/M5-money-receipts.md and .github/workflows/ci.yml across the implementation. Ran pnpm install --frozen-lockfile, pnpm build and pnpm verify. All 239 tests passed. Reviewed 48 tracked and 46 new files, including assets. git diff --check and new source whitespace checks passed. The handoff was uncommitted.
- [x] (2026-12-23 19:49 IST) The owner authorized the M5 commit, push, PR and merge after green checks. Confirmed main at 06bfd47, healthy services and all three driving_school_test URLs. Repeated pnpm verify with 239 passing tests.
- [x] (2026-12-23 19:52 IST) Published dfe440a and opened PR #7. Fixed the Linux PDF extraction assertion in apps/worker/src/receipts/pdf.test.ts. Rechecked the exact CI extraction, all four Chromium tests and all 239 tests locally.

## Surprises & Discoveries

2026-12-23 19:52 IST. GitHub Actions run 51354347648 extracted the long receipt heading as “UPI REF ERENCE”. Other letter-spaced headings also contained extra spaces. All reference characters, figures and words were present. The test now uses its existing compact text for that heading and still verifies the full reference, single page, balance, amount and words.

2026-12-23 19:42 IST. The new legacy API test reproduced missingInputs=false on a ready original without a snapshot. This could promise a VOID PDF the worker cannot produce. It returned true after the fix.

2026-12-23 19:39 IST. The emulator did report offline in airplane mode. The independent web dropped-response check covered uncertainty after a server commit.

2026-12-23 19:30 IST. Temporary acceptance files disappeared between sessions. Recreated a fresh test pair and private fixture. During the first web run React Native Web reported an empty string child on Holidays.

2026-12-22 20:28 IST. Expo installed the sharing plugin and rewrote app.json formatting. Formatted that file and reran the full step.

2026-12-22 20:27 IST. The receipt failure alert uses its own audit source to respect the existing composite FK.

2026-12-22 20:26 IST. pnpm reported a React Native Metro config peer mismatch (0.88.1 expected, 0.88.2 installed). Check the export and actual clients during acceptance.

2026-12-22 20:23 IST. M4 action tests now check the exact remaining welcome templates after schedule edits and tick rollback.

2026-12-22 20:23 IST. The configured minimum accepts 0.0.0, so the version guard test sends a malformed release and checks 426.

2026-12-22 20:19 IST. Removed generated working_days default churn. Only the old push kind check was retired after validating a superset in one transaction.

2026-12-22 20:16 IST. Verified push_events_kind_check on the M4 fixture has exactly three kinds.

`packages/db/seed/demo.ts` consumes FY 2026-27 numbers for both DECCAN and KONKAN. Renaming either prefix cannot make the next number 0001. The existing 12-way test in `packages/db/test/rls.test.ts` exercises the counter alone. M5 needs concurrent requests through the API.

`packages/db/prisma/schema.prisma` already has all three financial tables. ReceiptFile has no rendering inputs or claim fields. An old pending file could otherwise print today's balance or school name. `apps/api/src/modules/owner/settings/logo.ts` removes the previous logo after a successful change. The API and worker also run from different directories, so identical relative storage paths can refer to different files.

The M3 admission response is a strict two-ID object. Several M3/M4 tests count all messages for a newly admitted student. The new welcome record requires checking the template and the change in count for each action. Preserve the checks that ticks roll back and schedule changes send nothing.

## Decision Log

2026-12-23 19:49 IST. The owner authorized publication and requested a separate M6 branch and thread after merge. Use the existing M5 branch and gate the merge on the GitHub checks for the submitted revision.

2026-12-23 19:43 IST. For legacy files the owner can reverse a payment, with the original left intact. Issuing a VOID PDF still requires the original snapshot. The test fixture covers this exception separately from new M5 receipts.

2026-12-23 19:42 IST. Treat download readiness and availability of original inputs independently. Show the ready original, warn before confirming an irreversible correction without a printable copy, and leave the new historical VOID row unavailable.

2026-12-23 19:39 IST. Keep physical-device testing separate. All applicable M5 flows ran on the emulator, so no real phone access was needed.

2026-12-23 19:31 IST. The S3 signGet interface takes a verified VersionId to prevent a version change between validation and download.

2026-12-23 19:30 IST. Retain uncertain submissions after temporary read errors. Reject changes to the course or discount on a paid replay. Check the receipt scheduler independently after Redis loss and sign the exact verified object version. A lost logo upload acknowledgement requires the same reference check as a failed Settings transaction.

2026-12-22 20:27 IST. Read and match the stored digest and file ID before returning either local bytes or a freshly signed attachment.

2026-12-22 20:19 IST. Prisma reset lacks fresh consent. Used the approved second empty pair alternative and left db:reset unrun.

2026-12-22 20:16 IST. Resumed after the pause by explicit owner instruction. Include student ID, student and course names, archive and enrollment status on owner payment pages so direct links have authoritative context.

2026-12-22 20:07 IST. The owner explicitly directed this fresh M5 thread to execute the plan. Proceed through all eight steps on the existing branch without another approval round. Preserve normal databases and use fresh disposable services for rehearsals and walkthroughs. Record the accepted choices in ADR-027.

**Dates and balances.** Use the school's Kolkata date as the default. Allow earlier payment dates, reject future dates, and derive the financial year from the payment date even when recorded in a later year. Apply a changed prefix to subsequent receipts without resetting the school/year counter. Collect against active or completed enrollments of unarchived students. Preserve history and allow an authorized correction by void even after archive. Count valid historical collections regardless of later archive. Home outstanding covers active and completed enrollments of unarchived students. A void removes the amount from its original collection period.

**Retries.** Keep the admission response unchanged. The first payment uses the admission UUID in the independently unique payment column. Later payments have their own UUID. Compare normalized payment terms and origin before replay, including whether an admission had a payment. Return a conflict on changed financial intent. Never attach a new payment to an old admission on retry. Keep existing unpaid admission and retired-ID replay semantics. A void needs a nonblank reason. A repeated identical void returns the same file ID. A different reason cannot replace it.

**Receipt history.** Capture display data at issue time, including totals after this payment. These values describe the issued document only. Always compute live balances from valid payments. Keep the private logo referenced by a receipt even when Settings changes. A VOID copy shows the original figures labelled as such, date and reason for reversal and a conspicuous VOID watermark. Preserve both versions even if void happens before the first render. Make archived corrections explicit and irreversible in the UI. Never invent historical details for an old pending file without reliable inputs.

**Delivery boundary.** Follow flows A–C for outbox rows. Record one welcome or receipt message per successful action, using the consent gate and an M5-only source marker. M7 owns actual delivery and resend. Its dispatcher must explicitly exclude historical M4 and M5 inspection rows. The M5 sweeper recovers receipt renders and retains M4 fake push recovery. Future message delivery and report exports join when their handlers exist. Use the worker instruction of three attempts total with 30 s exponential backoff, consistent with M4. Record an owner-only fake alert for terminal receipt failure.

## Outcomes & Retrospective

2026-12-23 19:52 IST. The CI follow-up changed only a test and this plan. Receipt output is unchanged. Check the [PR checks](https://github.com/sujalc879/driving-school-kit/pull/7/checks) for the latest run.

2026-12-23 19:43 IST. All eight steps passed on m5-money-receipts at 06bfd47. The frozen-lockfile install, the six builds including web export, Biome checks on 257 files, all six typechecks and 239 tests passed. Both walkthroughs completed independently. The earlier Metro peer warning did not prevent either client from working. Prisma reset was omitted because fresh consent was unavailable. The clean six-migration deploy and M4 upgrade succeeded on independent disposable pairs. S3 used injected fakes. Live cloud setup, message delivery and recipient testing are outside this milestone.

2026-12-23 19:42 IST. The legacy regression ran in the real test database and the rendered screen suite. The two clean walkthrough fixtures used M5 snapshots.

2026-12-23 19:39 IST. Android emulator passed including both PDF attachments, restored airplane mode, a single UPI retry and both admission paths. Signed out and stopped the verified emulator, Metro, API, worker and mapped disposable pair. Physical device testing was unnecessary. The Moto G54 and USB forwards were untouched.

2026-12-23 19:31 IST. Web signed out after successful offline, lost response, overpayment, void and admission scenarios.

2026-12-22 20:28 IST. 38 app tests, pnpm build including web export, and pnpm verify with 235 tests passed. Confirmed Expo 58.1.1 and read versioned SDK reference, sharing, file system, router, crypto and llms.txt before app edits.

2026-12-22 20:27 IST. 13 focused API and 33 worker tests passed. pnpm verify passed 227 tests including duplicate schedulers, claim takeover, publication before transaction failure, hash mismatch, dead letters, fake alerts, expired reads and cross-school downloads.

2026-12-22 20:26 IST. 9 storage, 4 Chromium PDF and 4 Settings checks passed. All 208 tests passed. Checked six Noto files and both licenses by SHA-256. S3 remained mocked.

2026-12-22 20:23 IST. 41 focused and 195 full tests passed. Paid, unpaid and retired admission replays, financial conflicts, slot clashes, assignment push, skip reasons, voids, discounts, archive and sums above int32 covered.

2026-12-22 20:23 IST. Initial 404 became 201. Six focused tests and 193 full tests passed. Concurrent requests numbered 1–20, independent school 1, rollback then 21. Verified prefix, FY, archive, void, duplicate and overpayment races.

2026-12-22 20:19 IST. 43 focused checks and 188 full tests passed. An M4 upgrade and two reseeds preserved counts and counters. A separate empty pair deployed all six migrations and passed inspect-demo. Both pairs stopped.

2026-12-22 20:16 IST. Shared 18 passed. pnpm verify passed all 185 tests. Seeded the M4 upgrade fixture on a newly created loopback pair at 54339 and 63809.

## Context and Orientation

`docs/BUILD_GUIDE.md` M5 and `docs/ARCHITECTURE.md` Rules the schema enforces, flows A–C and J, Screens → Owner and Security, reliability and operations define the scope. A financial year (FY) runs 1 April through 31 March. Store integer paise and calendar dates, use UTC timestamps and derive business time only from `@ds/shared/time`. Amount due is the enrollment's copied fee minus discount minus the sum of valid payments. Reuse `packages/shared/src/{money,calendar,time}.ts`, `packages/db/src/student-list.ts` and `packages/db/src/receipt-counter.ts`. ADR-015 preserves issued documents, ADR-018 and ADR-023 protect retries, ADR-005 defines the outbox, ADR-006 and ADR-010 cover PDF and storage.

PostgreSQL row-level security (RLS) filters each transaction by school. Use only the authenticated session's school through `req.withSchool` and its transaction client. `apps/api/src/plugins/school-context.ts` locks the school and checks writability on writes. `apps/api/src/modules/owner/common.ts` supplies the actor and audit helper. `apps/api/src/plugins/after-commit.ts` collects fake push jobs per transaction and publishes only on success. An outbox row is durable work saved in the same transaction as its cause. Redis may lose a job without losing the row.

Existing database constraints enforce one payment per school/request UUID, one receipt number per school and one file per payment and kind. The initial migration's `payments_keep_history` permits only a valid-to-void transition. `receipt_files_keep_ready` protects issued rows. Keep forced RLS, both policies, composite school references, checks, triggers, partial indexes and the trainer exclusion constraint. Use tagged SQL, safe integer conversions and sequential awaits for dependent operations. No raw database clients outside the DB package. Only a scheduler may enumerate schools with `withPlatform` here.

## Plan of Work

**Step 1. Contracts and money.** Add `packages/shared/src/receipts.ts` and `packages/shared/src/contract/payments.ts`. Export via both index files, extend `contract/admissions.ts`, add owner permissions in `contract/auth.ts` and errors in `packages/shared/src/errors.ts`. Validate positive int32 paise, actual calendar dates, UUIDs and trimmed text with strict Zod objects. Reject cash with a UPI reference. Reuse parsePaise and formatINR. Generate English words with integer division and remainder, including paise, lakh and crore, singular forms and the int32 maximum. Test the FY cutoff, rollover of century suffixes, four-digit minimum padding and no truncation after 9999.

**Step 2. Durable file inputs.** Extend ReceiptFile in `packages/db/prisma/schema.prisma` and create a new reviewed migration under `packages/db/prisma/migrations/`. The fields below allow existing rows to survive unchanged. Require complete validated snapshots for newly issued receipts in the writer, protect populated inputs against change and pair the claim timestamp with its token. Leave the ready-file trigger intact. In a hand-written transactional change extend the push kind allowlist to include `receipt_failed`. Validate the replacement with all previous kinds before retiring only the old kind check. Inspect the actual constraint name first. Reject any unrelated generated drops. Test old and new kinds and rejection of unknown kinds in `packages/db/test/schema-guard.test.ts`. Extend `packages/db/test/rls.test.ts` for snapshot protection, tenant isolation, stale claims and rollback. No new table.

Update `packages/db/seed/demo.ts` to populate inputs on fresh fixture creation and test repeated seeds. Recognize pre-M5 demo rows only by their known fixture IDs and verified data. On an explicit disposable demo reseed, populate missing snapshots from the matching original fixture inputs for pending demo rows only. Exclude unverified historical rows from automatic rendering, show “Historical receipt unavailable” for missing inputs, and never alter ready rows or fabricate original balances. Add a guarded, disposable `packages/db/seed/m5.ts` fixture and inspection mode as described below.

**Step 3. Owner payments.** In `apps/api/src/modules/owner/payments/{routes,schema,service,queries}.ts` add the owner routes below and register them in `apps/api/src/server.ts`. Use Fastify role guards, app version enforcement, strict schemas on all inputs and outputs, and the standard error envelope. Resolve the scoped enrollment, take the write lock in school then enrollment order and recheck under lock. Look up a replay before mutable eligibility and balance checks. Compare enrollment, normalized terms and origin. For an exact replay return the original identifiers even after full payment or void. On a unique request race, look up the winner in a fresh school transaction after rollback. Never treat another uniqueness violation as a replay.

Extract the consent gate from `apps/api/src/modules/ticks/messages.ts` to `apps/api/src/modules/messages/gate.ts` before creating payment message rows. Retain the current tick callers and tests. Read valid payments and reject an excess before allocating a number. Call `takeReceiptNumber(tx, schoolId, fy)`, insert payment, original pending receipt with snapshot, gated message and payment audit in one transaction. Return identifiers only after commit. List payments with both file states, stable descending paid date, creation time and ID, a scope-checked cursor and calculated totals. Void under the same lock, using only status, reason and timestamp. Create one separate pending void file and audit the actor in that transaction. Skip any still-queued associated M5 receipt message with a reason. No counter increment, outbound void message, update to the original or hard deletion.

**Step 4. Admission and Home.** Call the same payment writer from `apps/api/src/modules/owner/admissions/service.ts` using its transaction before generating sessions. A clash, invalid payment or audit failure rolls back the entire admission, counter, outboxes and audits. Preserve the M4 trainer assignment event with no financial fields. Use the same gate as Step 3 for the paid and unpaid admission variants. Require opt-in, no opt-out, guardian details and consent when under 18 at admission, a connected school account and a writable plan. Store a specific skip reason on failure. Always issue the PDF independently. Keep the M4 tick delay intact.

Implement Home totals in the owner payment queries. Sum valid receipts by paid date for today and month to date, aggregate payments per enrollment before summing balances, and return zero for empty sets. Prevent join multiplication. Verify against the student detail, list and M4 course completion balance. Keep trainer contracts fee-free. Update the admission, tick, push and class action tests to assert precise message categories and counts.

**Step 5. Private files and PDF.** Extend `packages/integrations/src/storage/` and its package exports. Share the same absolute repository-relative local root between API and worker. Preserve the logo adapter and extend it to S3. In `apps/api/src/modules/owner/settings/{logo,service}.ts`, verify references under the school lock before cleaning up an old logo after commit. Keep unpublished-upload cleanup and test a replacement racing payment. Reject unsafe paths, cross-school keys and symlinks. Stage files privately on the same filesystem and publish atomically without replacement. Use conditional creation on private encrypted S3 with versioning enabled for receipts. Never expose a directory, accept a user key, or grant receipt overwrite or deletion through this adapter.

Add `apps/worker/src/receipts/{template,pdf}.ts` and licensed Noto Sans and Noto Sans Devanagari assets with license and source checksums under `apps/worker/assets/fonts/`. Escape text, embed only validated local image and font bytes, disable scripts and network access and await fonts and image decoding. Use one reusable Chromium browser per process, isolated page per job closed in finally, and clean shutdown. Print school, logo when present, address, receipt number, payment date, student, course, mode, reference if present, amount and words, fee, discount, net fee, paid and balance. Exclude private notes. Test long names, ₹, Indian scripts and VOID legibility with real local Chromium and dev-only pdf-parse. Install Chromium during setup and CI provisioning before offline tests. No network in tests.

**Step 6. Render jobs, sweeper and download.** Extend `apps/api/src/plugins/{after-commit,school-context}.ts` to collect typed receipt and push jobs together without mixing queues or losing a retried transaction. Add `apps/worker/src/receipts/{jobs,sweep}.ts`, wire startup and shutdown in `apps/worker/src/index.ts` and share scheduler paging with `apps/worker/src/schedule.ts`. Keep existing classroom jobs compatible. Wire the additional owner-only failure kind in `apps/worker/src/push.ts` and `packages/integrations/src/push/fake.ts`. No fee, phone, URL or credential in a queue, notification or log.

Claim one pending row atomically with a new token and time. Ignore fresh claims and terminal rows. Load and validate immutable inputs inside the school transaction. After commit retrieve the logo, render, hash and publish. Only the current token can finalize ready, release for retry or mark failed. Use the recovery rules below. Schedule `outbox.sweep` once a minute in UTC and scan on startup. Register twice in the existing Redis wiring test `apps/worker/src/heartbeat.test.ts` and prove only one scheduler. Use fakes for handler tests. Add the download route with an authenticated school-scoped lookup and verify the exact expected key. Perform storage access or URL signing after the transaction. Return private no-store responses, including for read-only schools. Update `turbo.json`, `.github/workflows/ci.yml` and README setup instructions.

**Step 7. Owner app.** Before app changes read `apps/app/AGENTS.md`, confirm the installed Expo major and consult matching versioned docs (currently `https://docs.expo.dev/versions/v58.0.0/`, file system, sharing and the Expo docs index). Add `apps/app/src/api/hooks/payments.ts` and `apps/app/src/owner/{payment-fields,payment-history}.tsx`. Integrate `apps/app/app/(owner)/students/{new,[id]}.tsx`, `apps/app/app/(owner)/home.tsx` and a dedicated `apps/app/app/(owner)/payments/[enrollmentId].tsx` screen. Reuse the owner layout, React Hook Form, Zod, server date, existing forms and paged lists. Show totals, amount preview, separate original/VOID controls, pending, ready and failed states, errors and an explicit reason confirmation. Disable unauthorized, offline and pending writes. Keep read access to archived history. Distinguish render state from message eligibility.

Generate one UUID per form. During a lost reply, timeout, 408 or 5xx freeze the exact submission and offer explicit Retry with the same UUID even if the slot disappears or balance becomes zero. No offline queue or automatic financial replay. A confirmed save releases the form before background invalidation. Refresh owner Home, lists, profile, availability and payment history on relevant changes, foreground and date rollover. Poll only visible pending receipts with a bounded interval and stop on terminal state or sign-out. Keep downloads out of persisted caches. Use a web Blob with URL revocation or a direct signed attachment download. Native writes a temporary private PDF, opens the OS share sheet and cleans up. Never forward API credentials to S3.

**Step 8. Evidence and review.** Exercise both walkthroughs below independently. Record sanitized evidence, active branch, migration and rollback rehearsal, exact test counts and any device or cloud limitations. Update `README.md`, `docs/ANDROID.md`, architecture, ADRs and this plan. Review tracked and untracked changes against every root Code Review Rule. Leave implementation uncommitted for the owner's manual review.

## Concrete Steps

Use the repository root in each shell. Commands below describe implementation **after approval**. Stop on errors. Never print secrets. Keep `.env` untouched. On the configured Mac use the pinned Node directory if needed.

```sh
export PATH="$HOME/.npm/_npx/b9377cdc96dc80f0/node_modules/.bin:$PATH"
node -v
pnpm -v
git status -sb
docker compose ps
export WHATSAPP_DRIVER=fake PUSH_DRIVER=fake STORAGE_DRIVER=local
node --env-file=.env --input-type=module - <<'JS'
for (const key of ["TEST_DATABASE_URL","TEST_DATABASE_ADMIN_URL","TEST_DATABASE_MIGRATE_URL"]) {
  const u = new URL(process.env[key])
  if (u.pathname !== "/driving_school_test" || u.search ||
      !["localhost","127.0.0.1","[::1]"].includes(u.hostname) ||
      (key === "TEST_DATABASE_URL" && u.username !== "app_user")) throw Error(key)
}
JS
pnpm verify
pnpm --filter @ds/shared test
pnpm verify
```

Expect Node 26.14.0, pnpm 9.15.9, branch m5-money-receipts and healthy Postgres and Redis. The first verify establishes the baseline. Run the last two commands after Step 1. Keep the DB, API and worker suites serial because they share the test database. Every step ends with `pnpm verify`, meaning lint, all six typechecks and all tests green.

For Step 2 and each independent walkthrough create a fresh pair in a dedicated shell. Reuse the M4 helper names. Stop if either port is occupied. Never adopt existing containers. Wait until the final probes return 1 and PONG after initialization.

```sh
umask 077
m5_private=$(mktemp -d)
m4_files="$m5_private/storage"
mkdir -m 700 "$m4_files"
m4_pg=$(docker run --rm -d -p 127.0.0.1:54339:5432 --tmpfs /var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
m4_redis=$(docker run --rm -d -p 127.0.0.1:63809:6379 redis:7-alpine)
docker exec "$m4_pg" psql -U postgres -d driving_school -Atc 'SELECT 1'
docker exec "$m4_redis" redis-cli ping
source scripts/m4-disposable.sh
m4_disposable db:migrate
```

Seed the disposable upgrade fixture at the end of Step 1, before editing the schema or regenerating the client. Generate the migration once after editing the schema. Read the generated SQL, add reviewed SQL and inspect again before deploying. Confirm every connection and shadow database is on the new temporary server. Run the reset only through the guarded helper on disposable `driving_school` at 127.0.0.1:54339 with any required fresh Prisma consent. Never reset port 54329. If consent is pending, rehearse a fresh deploy on a second newly created disposable pair instead and record the reset as outstanding.

```sh
# Seed the disposable M4 database before deploying M5, using the M4 client and seed.
m4_disposable db:seed > "$m5_private/before-m5"
m4_disposable db:migration:new -- --name m5_money_receipts
cat packages/db/prisma/migrations/*_m5_money_receipts/migration.sql
pnpm db:generate
m4_disposable db:migrate
m4_disposable db:seed > "$m5_private/after-m5"
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
# Only after confirming the upgrade and reset consent
m4_disposable db:reset > "$m5_private/reset-log"
pnpm db:migrate -- --test
pnpm --filter @ds/db test test/rls.test.ts test/schema-guard.test.ts
pnpm verify
```

Expect the clean migration sequence to finish, no changes to existing issued records and all guard tests to pass. The inspect-demo mode should verify the two schools still have three original payments each, including one void, four file rows and unchanged counters. Repeat the seed to check idempotency. Use a separate empty pair for each walkthrough. Run these focused commands after the corresponding edits.

```sh
# Step 3, run the first command before and after registering the route
pnpm --filter @ds/api test src/modules/owner/payments
pnpm verify
# Step 4
pnpm --filter @ds/api test src/modules/owner src/modules/ticks src/modules/class-actions
pnpm verify
# Step 5, after the package manifest edits
pnpm install
pnpm --filter @ds/worker exec playwright install chromium
pnpm --filter @ds/integrations test
pnpm --filter @ds/worker test src/receipts
pnpm verify
# Step 6
pnpm --filter @ds/api test src/modules/owner/payments src/modules/owner/settings
pnpm --filter @ds/worker test
pnpm verify
# Step 7, install after checking the matching SDK documentation
(cd apps/app && npx expo install expo-file-system expo-sharing)
pnpm --filter @ds/app test
pnpm build
pnpm verify
# Step 8, after acceptance
pnpm install --frozen-lockfile
pnpm build
pnpm verify
git diff --check
git status -sb
```

In Linux CI, provision `pnpm --filter @ds/worker exec playwright install --with-deps chromium` before tests. Keep the SDK-compatible lockfile. Expect a successful web export, all packages built, no diff errors and only intentional M5 paths. Inspect new files separately.

## Validation and Acceptance

The following scenarios group the automated tests and expected outcomes. Put the first assertion in place before adding the route. `records one numbered cash payment` must reproduce a 404 before registration and a 201 afterward on the same valid fixture.

| Test | Evidence required |
| --- | --- |
| `numbers twenty competing payments without gaps` | Issue 20 simultaneous HTTP requests with different UUIDs against one sufficient balance. Verify exactly numbers 1–20, payments, original files, messages and audits. Another school starts at 1. Force a late rollback and prove the next successful number is 21. |
| `uses the financial year of paidOn` | With the clock after both dates, 31 Mar 2027 uses 2026-27 and 1 Apr 2027 uses 2027-28, each starting at 0001. Check prefix changes and midnight IST. |
| `rejects payment above balance` | Reject zero, negative, fractional paise, overflow, invalid dates and invalid mode/reference. Two competing payments that together exceed the balance cannot both succeed. Equal-to-balance works. No residual counter advance, audit or outbox on rejection. |
| `replays a committed payment exactly once` | Parallel duplicates return 201/200 with identical results. Retry after lost response, zero balance and void. Changed terms fail. Two simultaneous voids produce one reversal, one VOID file and one audit. |
| `admits with or without money atomically` | Exercise both variants, assignment push, an occupied slot, audit failure, excess, same UUID replay and retired unpaid replay. Verify all related rows or none. Cover every consent gate, opted-out adult and minor, connection and expiry. No messages on void or class edits. |
| `isolates all owner payment operations` | Every endpoint checks missing login 401, wrong role 403, version 426, invalid input and scope injection 400, foreign/missing IDs and cursors 404. Expired and suspended plans allow reading and download only. Test role change, no tenant context, archived history, and trainer responses and push payloads without money. |
| `totals valid collections and outstanding fees` | Exercise yesterday, today, prior month, voids, discounts, multiple enrollments, partial payments, completed and archived records, no rows and sums above int32. Check no duplicate rows across pages. |
| `preserves the original across delayed rendering and void` | Change logo, names and balance before rendering. Parse at least one PDF page and check number, words, currency and original totals. Verify branding and distinct VOID watermark. Race void with the first render and compare stored bytes and SHA-256 after retries. |
| `recovers a lost render without replacing bytes` | Simulate rollback, Redis outage after commit, duplicates, stale claim takeover, upload followed by DB failure, exhausted attempts, retained failed job, tampered file, wrong school and private storage errors. Verify the S3 adapter through injected SDK fakes, including conditional writes, encrypted storage and one-hour URL expiry. Prove recovery past two minutes, no early sweep, no false-ready row, no duplicate alert and no real network. |
| `retries an uncertain payment without a second save` | Render tests cover double tap, offline reconnect, timeout after commit, changed balance, receipt polling, denied access, repeat void, expired link refresh, share cancellation and temporary file cleanup. |

**Walkthrough setup.** Use a fresh empty disposable pair above with the reviewed migrations deployed. The new seed accepts only the helper's loopback DB, local storage and fake drivers. Run create once and refuse an occupied fixture identity. Use inspect for read-only checks. Keep storage in its own private subdirectory, separate from credential files. Have the fixture generate a small valid PNG at the path below for the owner to select. Create a separate TMS school, an owner `owner-m5@example.test` with a generated private password, trainer Suresh, Ravi, and a ₹6,500 course with ₹500 discount on Ravi's enrollment. Give the school a test address and a recognizable synthetic logo from `$m5_private/school.png` via web Settings before taking payment. Start with no payments, counters or other dues. Keep seed output private. The fixture uses the guarded storage path to locate its private parent directory. Run from the root in the disposable shell.

```sh
export CLOCK_OVERRIDE=2027-01-04T06:55:00+05:30
m4_disposable --filter @ds/db exec tsx seed/m5.ts create > "$m5_private/fixture"
m4_disposable --filter @ds/api dev &
m4_disposable --filter @ds/worker dev &
jobs -l
curl -fsS http://127.0.0.1:4104/health
```

Wait for `{"status":"ok"}`. In a separate persistent root terminal run `scripts/android-emulator.sh metro 4104 8084`. Use a private web profile at http://localhost:8084 first. For the separate Android run, start `scripts/android-emulator.sh run` in its own persistent terminal, check `scripts/android-emulator.sh status` for DrivingSchoolTest at emulator-5580 and use `scripts/android-emulator.sh open 4104 8084`. Only that helper may control Android. Leave personal phones and their forwards untouched.

**Payment and reversal.** Sign in as the fixture owner. Students → Ravi → Record payment should show ₹6,000 due. Enter ₹2,000 cash on 04 Jan 2027. Confirm one original file moves from pending to ready and Home shows ₹2,000 today, ₹2,000 this month and ₹4,000 due. Open the PDF and verify `TMS/2026-27/0001`, “Rupees Two Thousand Only”, address, logo, student, course, payment date, mode and balance. Download on web. On Android open the share sheet, verify the PDF attachment and dismiss without sending. Attempt ₹4,000.01. Expect a clear refusal and unchanged counts. Void with reason “Wrong amount”. Expect ₹6,000 due, both collection tiles at zero and a new VOID document. Run `m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect` before and after. Compare the original's stored and independently recomputed file hashes, file counts and distinct keys. The next real payment must be 0002.

**Retry and admission.** On the emulator enable airplane mode through its own Settings, try saving ₹6,000 by UPI with a synthetic reference, restore connectivity and retry once. Confirm one valid 0002 and zero balance. Restore the previous emulator state. Loopback port forwarding may survive airplane mode, so independently simulate loss of the first successful response and prove an unchanged retry uses the same UUID even after the balance reaches zero. No background payment on reconnect. Simulate each response loss on an independent fixture or replay the same request in the automated client test. Admit a second synthetic adult with a free slot, no discount and ₹500 cash. Expect one enrollment, one schedule, receipt 0003 and ₹6,000 due for that student. Admit a third without payment. Expect no new receipt. Inspect gated rows and confirm no real calls, notifications or messages. Repeat the web retry with browser offline controls.

## Idempotence and Recovery

Run generation of a migration only once. Never edit an applied migration. Recreate a failed disposable rehearsal from empty containers. On a shared environment stop the affected workers, preserve data, diagnose migration state and use a reviewed forward correction. A code rollback leaves the extended schema and pending rows intact. Never reset a shared database, decrement counters, delete financial rows or rewrite issued PDFs. Do not deploy an older worker that cannot process the new job or alert kinds alongside producers.

Compare job name, school, file ID and state before acting on a retained job. Enqueue only missing work older than 120 seconds, including abandoned claims, without duplicating waiting, delayed or active jobs. Match the scanned token and timestamp before conditionally reconciling an exhausted job to failed and keeping its dead letter. A later attempt cannot finalize a newer claim. When bytes already exist, validate the object belongs to this exact school, file, kind and snapshot and verify integrity before adopting the stored bytes and their actual hash. Publish identity and content digest in atomic object metadata. Compute inputSha256 over the canonical immutable rendering inputs including kind and logo key, with void fields only for the VOID copy. Do not assume two Chromium renders are byte-identical. Quarantine any mismatch for investigation without replacing it. Make owner failure recording atomic and idempotent. Never sweep terminal or inspection-only messages into delivery. Test time jumps with the injected clock because CLOCK_OVERRIDE freezes time.

For cleanup, sign out, stop the verified emulator with `scripts/android-emulator.sh stop`, stop Metro and only the API/worker jobs shown by `jobs -l` in the disposable shell. Verify both mappings again before stopping only these temporary containers. Remove only private artifacts created for this run after recording sanitized evidence.

```sh
docker port "$m4_pg" 5432/tcp | grep -qx '127.0.0.1:54339' &&
  docker port "$m4_redis" 6379/tcp | grep -qx '127.0.0.1:63809' &&
  docker stop "$m4_pg" "$m4_redis"
unset CLOCK_OVERRIDE
```

## Artifacts and Notes

2026-12-23 19:43 IST. **Code Review Rules.** Checked all tracked edits and new paths, including the SQL, assets, fixtures and lockfile. Owner operations take the school from the authenticated session, validate strict input and use the school transaction. The only new platform call lists schools for schedulers. No new raw clients, unsafe SQL or tenant tables. The reviewed migration keeps forced RLS, both policies, composite foreign keys, exclusion constraint, partial indexes, triggers and checks. It validates an expanded push kind constraint before retiring the narrower copy in the same transaction.

Payment updates are limited to the void fields. Each financial action records its audit and outbox rows atomically. The school and enrollment locks protect integer paise balances and gap-free allocation. Signed downloads check the stored digest and target the verified version. Receipt publication never overwrites the original. API jobs publish after commit and both the renderer and storage calls run outside request transactions. The inspection rows use the shared consent gate. Trainer reads and assignment alerts exclude money and the failure alert is restricted to owners. Found no added secrets, real contact data or new environment variables. No unresolved review findings.

2026-12-23 19:43 IST. Final pnpm verify with isolated test data and fake drivers. DB 70, API 70, shared 18, integrations 9, worker 33 and app 39 total 239, up from 182. All six test tasks ran uncached. Node 26.14.0, pnpm 9.15.9. Verified all three URLs on local port 54329 target driving_school_test, including app_user for tenant tests. The locked install also regenerated the Prisma client. The web build exported dist. All six Noto checksums and both licenses matched.

2026-12-23 19:39 IST. Android, separate fresh school. Receipt 0001 for ₹2,000 cash left ₹4,000 due. Rejected ₹4,000.01 and void restored ₹6,000 due and zero collections. Dismissed both share sheets without sending. Original SHA-256 d6c058c92bcf480fe7bd4b281b5bb429af9bc83ae2249ef6275c99b4e4db3329 remained unchanged. VOID SHA-256 1e56b593cd6b685573c7c94202e2d07ce08c3b81f2cb5bdfb61092ced37fd842. Offline Save was disabled. After restoring connectivity, inspection showed only voided 0001. Explicit ₹6,000 UPI retry produced 0002 and zero due. ₹500 admission produced 0003 and unpaid admission produced no payment. Final inspection showed three enrollments, 21 sessions, four verified PDFs and four skipped messages. Home showed ₹6,500 today and this month and ₹12,500 outstanding.

2026-12-23 19:31 IST. Web 0001 pending → ready. The original hash f70d60557a0f8bea0e702a7356dc8854dcfae30f3005a550c550bf1e30f61682 matched both downloads and independent storage inspection. VOID hash abc2d268a7b0418fb5d37b7860d773167d90f1fd45410adce0c7ce0140591aa1 differed. Offline Save issued no request. Dropped a committed 201, refreshed to zero due, retried the identical UUID and payload, and received 200 for 0002. Paid admission produced 0003. Unpaid admission left numbering intact. Three enrollments, 21 sessions, four verified ready files and four skipped inspection messages. Final Home showed ₹6,500 collected and ₹12,500 due.

Observed planning evidence on 22 Dec 2026 at 19:57 IST. Node v26.14.0, pnpm 9.15.9, healthy Postgres and Redis, 223 files checked. Six typecheck tasks passed from cache. Six test tasks ran uncached. DB 67, API 57, shared 15, integrations 1, worker 12 and app 30 total 182. This was the M4 baseline. Never include student data, temporary passwords, PDF contents or signed links in logs.

## Interfaces and Dependencies

All endpoints below use the `/v1/owner` prefix, authenticated `permissions.managePayments = ["owner"]` and strict UUID parameters. Retain the existing admission permission and schemas for older clients. Dates are YYYY-MM-DD, timestamps are ISO UTC, amounts are integer paise. The following names define the shared Zod inputs and outputs.

```ts
type PaymentFields = { amountPaise: number; mode: "cash" | "upi"; paidOn: string; upiRef?: string; note?: string }
type RecordPayment = PaymentFields & { enrollmentId: string; clientRequestId: string }
type Recorded = { enrollmentId: string; paymentId: string; receiptNo: string; originalFileId: string }
type Voided = { paymentId: string; voidFileId: string; voidedAt: string }
type FileState = { id: string; kind: "original" | "void"; renderStatus: "pending" | "ready" | "failed"; missingInputs: boolean }
type PaymentItem = PaymentFields & { id: string; receiptNo: string; status: "valid" | "void"; voidReason: string | null; voidedAt: string | null; files: FileState[]; messageStatus: "queued" | "skipped" | null }
type PaymentPage = { studentId: string; studentName: string; courseName: string; archived: boolean; status: "active" | "completed" | "cancelled"; items: PaymentItem[]; nextCursor: string | null; feePaise: number; discountPaise: number; paidPaise: number; balancePaise: number; today: string; readOnly: boolean }
type Collections = { today: string; todayPaise: number; monthPaise: number; outstandingPaise: number }
type Download = { filename: string } & ({ kind: "local"; base64: string } | { kind: "s3"; url: string; expiresAt: string })
type ReceiptJob = { schoolId: string; receiptFileId: string }
type ReceiptMetadata = { receiptFileId: string; inputSha256: string; sha256: string }
type ReceiptStore = {
  putIfAbsent(key: string, bytes: Uint8Array, metadata: ReceiptMetadata): Promise<"stored" | "exists">
  read(key: string): Promise<{ bytes: Uint8Array; metadata: ReceiptMetadata; versionId?: string }>
}
type S3Receipts = ReceiptStore & { signGet(key: string, seconds: 3600, versionId: string): Promise<string> }
```

| Method and path | Input and result |
| --- | --- |
| POST /admissions | Add optional `firstPayment: PaymentFields` to admissionSchema. Keep 201 or 200 `{studentId,enrollmentId}`. |
| POST /payments | recordPaymentSchema → 201 recordedSchema or 200 exact replay. |
| GET /enrollments/:id/payments | listSchema with cursor and limit, default 25 → paymentPageSchema. |
| POST /payments/:id/void | voidPaymentSchema `{reason: shortText}` → 200 voidedSchema. |
| GET /receipt-files/:id/download | Empty query → downloadSchema. Local dev/test returns bounded PDF bytes encoded as base64 for the JSON client. S3 returns an HTTPS attachment URL valid for one hour. Use safe filenames without path separators. |
| GET /collections | Empty query → collectionsSchema. |

Use the common error shape and shared error union. Add 409 `PAYMENT_EXCEEDS_BALANCE`, `ENROLLMENT_NOT_PAYABLE`, `PAYMENT_ALREADY_VOID`, `RECEIPT_NOT_READY` and `RECEIPT_RENDER_FAILED`. Reuse `REQUEST_CONFLICT` for a mismatched UUID and `INVALID_INPUT` for validation. Limit optional reference to 120 and note to 500 trimmed characters. Omit absent optional response fields. Return no standalone storage keys. Never include an API bearer token in a URL. Expose a signed S3 link only on explicit request. Label queued M5 records as delivery disabled. A missing snapshot on a pending legacy receipt is unavailable and excluded from polling. A ready legacy original with missing inputs stays downloadable. Warn that its reversal cannot produce a printable copy. Continue to serve all verified ready documents.

```ts
financialYear(paidOn: string): string
receiptNumber(prefix: string, fy: string, sequence: number): string
amountInWords(amountPaise: number): string
recordPayment(tx: Tx, input: RecordPayment, who: Actor, origin: "admission" | "payment"): Promise<{ created: boolean; result: Recorded }>
voidPayment(tx: Tx, id: string, reason: string, who: Actor): Promise<Voided>
paymentHistory(tx: Tx, enrollmentId: string, query: PageQuery, at: Date): Promise<PaymentPage>
collections(tx: Tx, at: Date): Promise<Collections>
enqueueReceipt(tx: Tx, job: ReceiptJob): void
renderReceipt(job: ReceiptJob, deps?: ReceiptDependencies, finalAttempt?: boolean): Promise<void>
sweepReceipts(queue: ReceiptQueue, at: Date): Promise<void>
usePayments(enrollmentId: string): UseInfiniteQueryResult<InfiniteData<PaymentPage>>
useCollections(): UseQueryResult<Collections>
```

Extend `receipt_files` with nullable `render_input jsonb`, `logo_key text`, `claim_id uuid` and `claimed_at timestamptz`, mapped to renderInput, logoKey, claimId and claimedAt. Index school and logo, retain the existing pending scan index. Pair claim fields and permit them only on pending rows. Validate renderInput with `receiptInputSchema` version 1 containing origin, school name and address, student and course display names, issuance fee, discount, paid and balance in paise. Join immutable payment fields and the separately stored logo key. Copy these inputs on void. Only the void renderer includes void fields. Never persist a mutable balance on an enrollment.

The BullMQ `receipts` queue has `receipt.render` with ReceiptJob and job ID equal to the file UUID, plus `outbox.sweep` with an empty object and scheduler pattern `* * * * *` UTC. ReceiptDependencies supplies the clock, injected PDF renderer and private store. ReceiptQueue needs add and getJob. Use the ReceiptStore and S3Receipts signatures above. The local driver uses an atomic rename of a fully staged, nonempty directory containing the PDF and metadata into a dedicated directory per logical key. Never replace an existing entry. Keep the logical key separate from the physical directory path. The S3 driver publishes both in one conditional put. Validate the full school and receipt path. Use `schools/{schoolId}/receipts/{fy}/{receiptNo}.pdf` and `{receiptNo}-void.pdf`, allowing only the structured prefix, FY and numeric sequence segments of receiptNo. Message keys are `receipt:<paymentId>` and `admission_welcome:<enrollmentId>`, with relatedType `m5_payment` or `m5_admission` and the corresponding UUID. The admission writer selects admission_receipt or admission_welcome. Standalone creation selects payment_receipt.

All added packages are on the approved list. Add `playwright` for Chromium in the worker and `pdf-parse` there for development tests. Use `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` in the shared storage adapter, and SDK-matched `expo-file-system` and `expo-sharing` in the app. Record the versioned font assets and licenses. Preserve existing package exports. Pass through existing `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR`, `AWS_REGION` and `S3_BUCKET` to the appropriate API and worker tasks. Use AWS runtime identity in production and mocked SDK calls in tests. No new environment variables or real AWS resources are required. Actual bucket configuration and live cloud validation remain deployment work.

Revision on 2026-12-23 19:43 IST. Added the owner payment page context for direct links, signed S3 downloads for the exact verified version, recovery of the scheduler after Redis loss and separate treatment of historical PDF readiness and render inputs. Updated the walkthrough evidence and recorded the approved fresh-database alternative to Prisma reset.
