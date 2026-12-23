# M6: Review and export fee collections

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

An owner opens **Home → Fee collection**, chooses a month, an Indian financial quarter or a financial year, and sees what the school collected. The owner can reconcile cash and UPI against receipts, inspect the daily or monthly breakdown, see which courses earned the money and review voids separately. Export the full period as Excel or PDF, download on web or open the device share sheet. Owners retain these actions during expiry and suspension. Trainers and platform admins have no access to these owner routes.

The quickest proof is April 2026 in the demo school. One valid ₹1,750 UPI receipt contributes to collections. The ₹500 void appears separately. March's ₹1,000 cash receipt belongs to the preceding financial year. The screen and both files must agree on unchanged data. No payment edits, receipt regeneration, charts, GST invoices, message delivery or recipient selection are part of M6.

## Progress

- [x] (2026-12-23 20:00 IST) Confirmed the clean existing branch `m6-fee-collection-reports` at `3ab35f1`, the M5 merge. Read the root and package instructions, architecture, decisions, build guide, research notes, plan template, Android guide, M5 plan and repository skills.
- [x] (2026-12-23 20:02 IST) Traced M5 payments, seed, isolation, job publication, recovery, storage and app file handling. Verified local test URLs, healthy services and the unchanged baseline. All 239 tests passed.
- [x] (2026-12-23 20:06 IST) Drafted `docs/plans/M6-fee-collection-reports.md`, the only file changed. Checked the title and 12 required sections, shell syntax, example JSON, seed arithmetic, coverage and whitespace. No implementation changes.
- [x] (2026-12-23 20:10 IST) Owner approved all seven steps and the proposed interfaces. Implement on this branch without publication. Include the Expo app and separate web and DrivingSchoolTest walkthroughs.
- [x] (2026-12-23 20:12 IST) Step 1. Added packages/shared/src/{fee-periods,fee-periods.test,contract/fee-reports}.ts and updated index.ts, errors.ts, contract/{auth,index}.ts. Shared 21 passed, pnpm verify 242 passed. Six M5 migrations and demo inspection passed on a fresh isolated pair.
- [x] (2026-12-23 20:14 IST) Step 2. Added packages/db/prisma/{schema.prisma changes,migrations/20261223144255_m6_fee_reports/migration.sql}, updated packages/db/src/index.ts, test/{tables,helpers,rls.test,schema-guard.test}.ts and docs/{ARCHITECTURE,DECISIONS}.md. 45 focused and 244 full tests passed.
- [x] (2026-12-23 20:15 IST) Step 3. Updated packages/db/src/{index,client,fee-reports}.ts, test/fee-reports.test.ts, apps/api/src/{server,plugins/school-context,modules/owner/{guards.test,fee-reports/{schema,routes,service,reports.test}}}.ts. Three focused DB tests and five API tests passed. pnpm verify passed 251 tests.
- [x] (2026-12-23 20:17 IST) Step 4. Added apps/worker/src/{documents,reports/{excel,template,pdf,render.test}}.ts, updated src/receipts/{pdf,template}.ts, packages/integrations/src/storage/{index,types,local,s3,exports.test}.ts, both package manifests and pnpm-lock.yaml. 12 storage and 23 rendering/receipt tests passed. pnpm verify passed 256 tests.
- [x] (2026-12-23 21:26 IST) Step 5. Updated apps/api/src/{server,plugins/{after-commit,school-context},modules/owner/{fixtures,guards.test,push.test,fee-reports/*}}.ts, apps/worker/src/{index,push,heartbeat.test,receipts/queue,reports/{queue,jobs,jobs.test,sweep}}.ts and packages/integrations/src/push/fake.ts. Focused API 44, worker 48 and storage 12 passed. All 275 tests passed in pnpm verify.
- [x] (2026-12-23 21:27 IST) Step 6. Updated apps/app/app/(owner)/fees.tsx, apps/app/src/{api/hooks/fee-reports.ts,auth/screens.test.ts,owner/{navigation.tsx,file-type.ts,receipt-file*,fees/*}}. All 49 app tests, six builds including web and 285 tests in pnpm verify passed.
- [x] (2026-12-23 22:34 IST) Step 7. Completed web and DrivingSchoolTest acceptance. Updated README.md, docs/{ANDROID,ARCHITECTURE,DECISIONS}.md, docs/plans/M6-fee-collection-reports.md, apps/worker/src/reports/{jobs,jobs.test,sweep}.ts, packages/integrations/src/storage/{types,local,exports.test}.ts and packages/db/test/fee-reports.test.ts. Reviewed tracked and new files. Frozen install, six builds, pnpm verify (290 tests) and whitespace checks passed.

## Surprises & Discoveries

2026-12-23 22:34 IST. DrivingSchoolTest resolves Excel sharing directly to the Bluetooth device picker, the only installed XLSX handler. The PDF chooser shows the filename. A regression test also reproduced a late write after the worker lost its response and cleanup had already marked the request deleted. The first run recorded zero removals for that version. The corrected sweep removed it once.

2026-12-23 21:32 IST. No Microsoft Excel installation was available. Used a second offline reader, LibreOffice Calc, to open and render the downloaded workbook. No upload to Google Sheets or message to a recipient.

2026-12-23 20:17 IST. ExcelJS types expect an ArrayBuffer for readback. S3 metadata serializes keys in schema order so tests compare parsed values. The existing Metro peer warning persisted on install.

2026-12-23 20:14 IST. Removed generated working_days default churn before applying. The only constraint retired was the old push kind check after validating its superset.

`packages/db/seed/demo.ts` creates three payments and four receipt files in each school. A void has both an original and a VOID copy. Joining files directly would repeat the void. The schools have matching amounts, so totals alone cannot prove isolation.

`apps/api/src/plugins/school-context.ts` already recognizes `allowReadOnlyExport`. Its early return bypasses both the write guard and job collection. The existing export probe in `school-context.test.ts` only counts visible schools. A real export needs post-commit publication even when the school is read-only.

The 20-table inventory in `packages/db/test/tables.ts` contains no export outbox. M5's `downloadSchema` accepts PDF filenames only, and `packages/integrations/src/storage/s3.ts` signs receipt versions for exactly 3,600 seconds. An export needs its own type, expiry and deletion rules. The worker already has Chromium and fonts. ExcelJS is approved but absent from `apps/worker/package.json`.

## Decision Log

2026-12-23 22:37 IST. The owner authorized committing and pushing M6, opening a pull request to main and merging once all checks pass. Create the local m7-whatsapp branch from the merged main and prepare a separate M7 thread.

2026-12-23 22:34 IST. Keep local cleanup recoverable by moving published pairs to a private deletion directory before unlinking. A retry can finish the deletion without touching a new file at the original key. A late worker requests another cleanup on success or lost acknowledgment. Recheck a failed request cleaned up early once more 24 hours after creation to catch an upload even if the worker never returns.

2026-12-23 20:15 IST. Limit in-memory document generation to 25,000 payments and 16 MiB per file to bound worker memory. Reject oversized downloads or generations without truncation. Screen pagination remains available.

2026-12-23 20:10 IST. The owner approved the M6 proposals below. Use the existing checkout and preserve all normal databases and the personal phone.

Approved choices from 2026-12-23.

**Period and list behavior.** Use one owner report endpoint parameterized by view and period. Show every date or month in chronological order, including zeroes, so gaps are visible. Default to the current Kolkata month. Use separate Valid and Voided receipt lists with their own counts and cursors. Both use the original payment date. A later reversal changes the original period. The collection count and every monetary subtotal use valid payments only.

**Labels and privacy.** Group by course ID and show the current course and student names, as in M5 payment history. This keeps renamed courses together and includes historical payments lacking PDF inputs. Issued receipts retain their original labels. Show receipt number, paid date, student, course, mode, amount, status and reversal time when applicable. Exclude phone numbers, dates of birth, guardian data, notes, UPI references and free-text reversal reasons from reports and shared files. The detailed correction remains in payment history.

**Freshness.** Each report response or export uses one consistent database snapshot. Label the file with the time the worker read the data in India. A change before the worker reads can appear in the export. A correction after publication requires a new export. This avoids saving extra copies of student records in the outbox. Show the time on the ready action so the owner can tell which data they are sharing.

**Access and retention.** Record an export request and its audit together. Issue a link only on an authenticated download request. Cap the link at one hour or less if the file expires sooner. End access 24 hours after publication and remove the file on the first due sweep, retrying failures. Retain minimal request and expiry metadata for safe replays. This separates private, short-lived exports from permanent M5 receipts.

**Acceptance boundary.** Use local storage, mocked S3, fake WhatsApp and fake push. Exercise the native chooser and dismiss it without sending. The build guide's send-to-self step is outside authorization. Use local Excel if available. Do not upload files to Google Sheets or any external service. Record an unavailable viewer or unperformed manual check explicitly.

## Outcomes & Retrospective

2026-12-23 22:34 IST. All seven M6 steps passed their verification gates. Owners can reconcile and export each period on web and in the Expo app, including while read-only. The walkthroughs and local file checks agreed on the April split and FY change. Microsoft Excel and Google Sheets were not exercised. Used LibreOffice Calc and ExcelJS offline. Android sharing stopped before recipient selection. Physical devices, iOS runtime, live S3 and actual delivery were outside these checks. The normal database was never reset. The changes were left uncommitted on m6-fee-collection-reports for review at the end of Step 7.

2026-12-23 21:27 IST. Step 6 integrates the mobile and web owner report, period navigation, status polling and local or signed file handling. Confirmed Expo 58.1.1 and consulted the matching SDK, Router, Sharing, FileSystem, Crypto and documentation index before app edits.

2026-12-23 21:26 IST. Step 5 passed replay, rollback, recovery, expiration, storage version and read-only export checks after resuming the approved work.

2026-12-23 20:17 IST. Step 4 exercised a 121-entry workbook and multipage Chromium report with Devanagari, escaped content, ₹ and the separate void. All storage calls used local files or injected SDK fakes.

2026-12-23 20:15 IST. Step 3 passed real RLS, FY, paging, first payment and concurrent reversal checks.

2026-12-23 20:14 IST. Step 2 passed the M5 upgrade, reseed and a separate seven-migration clean deploy without reset. Each seed inspection found three payments, one void, four snapshots and counters 1/2 per school. Both mapped throwaway pairs stopped. The test database also migrated successfully.

2026-12-23 20:12 IST. Step 1 shared contracts and period boundaries passed. M5 upgrade fixture verified before schema changes.

## Context and Orientation

`docs/BUILD_GUIDE.md` M6 and `docs/ARCHITECTURE.md` Flow K and Owner screen 7 define this report. A financial year (FY) runs from 1 April through 31 March. Q1 is April–June, Q2 July–September, Q3 October–December and Q4 January–March of the following calendar year. Monthly reports group by day. Quarterly and yearly reports group by month. Flows B and C and ADR-027 establish `payments.paid_on` as a calendar date, independent of entry time, rendering, archive or reversal time. Count one receipt per payment, including first payments at admission. Neither enrollment balances nor course prices represent collections.

`apps/api/src/modules/owner/payments/{service,queries,download}.ts` implement the M5 ledger, Home and file access. Keep `GET /v1/owner/collections` and its month-to-date and outstanding semantics intact. `packages/shared/src/{calendar,receipts,money,time}.ts` provide `istDate`, `formatDate`, `financialYear`, `formatINR`, `rupeeText` and the injectable clock. Keep amounts in integer paise, 100 per rupee. Store timestamps in UTC. Use Asia/Kolkata for business dates and display.

Flows J and K, Roles and permissions, Security, reliability and operations and ADRs 005, 006, 010, 019 and 021 govern access and exports. PostgreSQL row-level security (RLS) restricts rows to the school set in a transaction. Use the authenticated session school, `req.withSchool` or `withSchool` and only the supplied `tx`. The worker scheduler may use `withPlatform` only to page through school IDs. Never take school IDs from HTTP input. An outbox is a durable database record of work to do. Redis and BullMQ deliver jobs once the transaction commits. The worker rechecks the record before acting because jobs can repeat.

`apps/worker/src/receipts/{queue,jobs,sweep,pdf,template}.ts` demonstrate claim ownership, crash recovery and offline rendering. `apps/app/src/api/hooks/payments.ts` and `apps/app/src/owner/receipt-file{,.native}.ts` demonstrate authenticated downloads. Preserve these paths and their tests. Follow `AGENTS.md`, the guides in `apps/{api,worker,app}/AGENTS.md` and `packages/db/AGENTS.md`, and `.agents/skills/{add-api-endpoint,add-tenant-table,verify-change}/SKILL.md`.

## Plan of Work

**Step 1. Periods and contracts.** Add `packages/shared/src/fee-periods.ts`, `packages/shared/src/contract/fee-reports.ts` and corresponding tests. Export through `packages/shared/src/{index,contract/index}.ts`. Add the owner permission in `contract/auth.ts` and errors in `packages/shared/src/errors.ts`. Strict Zod schemas must validate view, period, FY suffix, bounds, status, paging, job identifiers, exports and responses. Reject malformed or mismatched periods and ranges whose endpoints cannot be represented. Derive start inclusive and end exclusive as calendar dates, never from device time. Reuse `listSchema`, `pageOf`, `ownerIdSchema` and existing date and money conventions. Keep M5 schemas compatible.

**Step 2. Export records.** First preserve a seeded M5 database on a new disposable pair. Extend `packages/db/prisma/schema.prisma` with the model below, School and User relations, and export the generated type in `packages/db/src/index.ts`. Generate one create-only migration. Read all SQL before applying. In the same transaction enable and force RLS, grant runtime CRUD and validate state checks. Apply `tenant_isolation` to `app_user` using the transaction-local school UUID for reads and writes, and `platform_access` to `app_admin` as specified in `packages/db/AGENTS.md`. In the new migration extend `push_events_kind_check` with `report_failed`. Follow the validated superset replacement pattern from `packages/db/prisma/migrations/20261222144635_m5_money_receipts/migration.sql`. Leave that migration untouched and preserve all prior kinds. Reject unrelated schema churn and drops of policies, triggers, functions, checks, partial indexes or `no_trainer_overlap`.

Update `packages/db/test/{tables,helpers,rls.test,schema-guard.test}.ts` for fixtures in both schools, table inventory, role grants, policies, the exact foreign-key and push-kind lists and invalid states. Prove the upgrade preserves financial history and a fresh deploy succeeds. Use the existing demo seed unchanged. Update the Data model, including the count of 21 tables and 20 children of schools, and append proposed ADR-028 in `docs/DECISIONS.md` with the approved choices. Update `docs/ARCHITECTURE.md` alongside the decisions.

**Step 3. One calculation for API and worker.** Add `packages/db/src/fee-reports.ts` and export it. Add opt-in repeatable-read isolation to `packages/db/src/client.ts` and pass report options through `apps/api/src/plugins/school-context.ts`. Set isolation at transaction creation, before the tenant setup query. Use a 30-second transaction timeout with a static operation label for report reads only. This keeps summary and detail consistent under concurrent writes without holding a school write lock. Leave defaults for other callers unchanged.

Use tagged `tx.$queryRaw` for aggregates over the indexed school and paid-date range. Group valid rows by day or month and mode, and separately by course ID. Cast date-only values explicitly to avoid session-timezone shifts. Convert bigint counts and sums to safe integers inside the DB package and reject overflow. Include archived students, completed and cancelled enrollments, inactive courses and unavailable PDFs. Join only the required school-scoped enrollment, course and student data. Filter each detail list by status and period before pagination. Validate cursor membership and use descending paid date, creation timestamp and UUID to break ties. The worker reads every page within one snapshot, checks counts and sums, then ends the transaction before rendering. Never silently truncate a report.

Add the failing test first in `apps/api/src/modules/owner/fee-reports/reports.test.ts`. Implement `apps/api/src/modules/owner/fee-reports/{schema,routes,service}.ts`, register in `apps/api/src/server.ts` and extend `apps/api/src/modules/owner/guards.test.ts`. Use the shared Zod schemas with Fastify, owner role, live session, version guard and private no-store responses. Keep the entire period summary independent of the selected receipt list or page.

**Step 4. File generation and storage.** Add approved `exceljs` to `apps/worker/package.json` and update `pnpm-lock.yaml`. Implement `apps/worker/src/reports/{excel,template,pdf}.ts`. Excel has exactly **Summary** and **Receipts**. Show school, period, snapshot time, valid totals, split, count, buckets and courses on Summary. Separate valid and clearly marked VOID rows on Receipts. Use numeric currency cells with a ₹ display format and paise precision, converting the exact `rupeeText` decimal only at the display boundary. Check precision and use exact formatted text if a value exceeds spreadsheet precision. All totals come from integers. Untrusted names are literal strings, never formulas or links.

PDF contains the same sections with repeated table headers, readable page breaks, escaped text, local Noto fonts and no remote resources. Extract shared browser and font handling from the M5 renderer, preserve its single-page behavior and support multipage reports. Reuse one Chromium per process, disable network and scripts, close each isolated page in finally and close the browser after both queues drain in `apps/worker/src/index.ts`.

Extend `packages/integrations/src/storage/{index,types,local,s3}.ts` with a separate export store and tests. Recompute the exact school key, validate file type, size, metadata and SHA-256 digest. Stage local files privately, refuse symlinks and publish without replacement. Use conditional encrypted S3 puts, private no-store attachments and the inspected version for signing and deletion. Pass a fixed signing time and round the remaining lifetime down to seconds. Refuse subsecond lifetimes. Keep receipt and logo permissions unchanged. Bound memory and reads, exercise a large multipage fixture and fail explicitly on resource limits without publishing partial files.

**Step 5. Export lifecycle.** Add export creation, status and download to the owner module, including `apps/api/src/modules/owner/fee-reports/download.ts`. Reuse `apps/api/src/modules/owner/common.ts` for actor and audit. Atomically insert the pending request, audit and collect the job. Compare normalized period, view, format and requester on replay. Recover only a matching request-ID race in a fresh tenant transaction. Give only the export POST `allowReadOnlyExport: true`. Separate the business-write check from job collection in `apps/api/src/plugins/{school-context,after-commit}.ts`. Collect and publish for that POST after commit even on expired and suspended schools. Retain existing write locks, permission checks, login flows and read behavior. Test via an injected publisher because production publishing is disabled in tests.

Wire `apps/worker/src/reports/{queue,jobs,sweep}.ts` into `apps/worker/src/index.ts`. Use a separate `reports` queue and extend startup and the existing UTC minute `outbox.sweep` in `apps/worker/src/receipts/queue.ts` to run both scans independently, including after scheduler loss. Use `apps/worker/src/paging.ts` across all schools, including read-only schools. Atomically claim pending work with a UUID and timestamp. Ignore fresh claims and terminal jobs. Read and validate report data in school scope, then render and publish outside the transaction. Finalize only with the matching claim. Use three attempts with exponential backoff starting at 30 seconds. Retain exhausted jobs and atomically record one failure audit and owner-only fake alert following M5. Update `apps/worker/src/push.ts` and `packages/integrations/src/push/fake.ts` with the exact source, action and role check. Preserve read-only suppression. No real push, WhatsApp, file URLs or receipt data in jobs or logs.

Status returns metadata only. Recheck ownership, readiness and expiry on download. After the transaction verify the expected file and issue a fresh, time-limited attachment or bounded local bytes. Recheck time before returning. Never expose a storage key as a client input. Deny downloads at expiry even while cleanup is pending. Sweep expired files and recover incomplete publication as described below.

**Step 6. Owner app.** Before touching any Expo or React Native API, check `apps/app/package.json` and the installed major (currently 58), read the matching `https://docs.expo.dev/versions/v58.0.0/`, `https://docs.expo.dev/llms.txt` and the linked Router, FileSystem and Sharing guidance. Add the link to `apps/app/src/owner/navigation.tsx` and the guarded route `apps/app/app/(owner)/fees.tsx`. Put components under `apps/app/src/owner/fees/` and hooks in `apps/app/src/api/hooks/fee-reports.ts`. Reuse `src/owner/ui.tsx`, `src/ui/forms.tsx` and the server date from `useSettings`. Provide month, FY and quarter selection with explicit year and date ranges, previous and next controls, totals, cash and UPI, count, breakdown, course split, Valid and Voided lists, Load more and clear loading, error, offline and empty states. Use English labels, Indian formatting, 48 px controls, 16 px body text and a textual VOID indicator.

Key queries under `owner` by session, period and status. Refresh after payments, voids, refocus and Kolkata rollover. Discard stale pages if counts change or the cursor becomes invalid. Hide old data on access loss. Use a dedicated export action since `useFinancialWrite` disables read-only actions. Prevent double taps, keep an uncertain request's UUID for explicit retry and never start a new export on reconnect. Poll pending metadata only while visible and online, with bounded backoff and manual refresh. Stop on terminal state, period change or sign-out. Show Ready with Download or Share, Failed and Expired with a fresh export action. Never share a stale selection.

Factor common file opening out of `apps/app/src/owner/receipt-file{,.native}.ts` without widening the receipt contract. Keep signed links and base64 out of query caches. On web revoke local Blob URLs and use a no-referrer attachment link for S3. On native use `expo-file-system` in private cache, check the session and active selection before `expo-sharing`, set the right MIME and iOS type and remove temporary files after success, cancellation or failure. Never send API headers to storage. Sanitize download errors and refresh a stale link only while the export is live.

**Step 7. Acceptance and review.** Run the independent walkthroughs below. Update `README.md`, `docs/ANDROID.md`, Flow K, Owner screen 7, file retention and the stale milestone description in `docs/ARCHITECTURE.md`. Finalize ADR-028 and this plan. Inspect tracked and untracked files against every Code Review Rule, including the migration, new endpoints, worker and lockfile. Record sanitized test totals, examples and limitations. Leave all work uncommitted for review. No push, PR or merge.

## Concrete Steps

All implementation commands below are for **after approval**, from `/Users/sujal/coding/project/driving-school-kit`. Stop on errors. Keep the existing checkout, user files, `.env` and volumes. Set the path in each shell. Before database tests or a test migration confirm these local targets. Never print connection strings.

```sh
export PATH="$HOME/.npm/_npx/b9377cdc96dc80f0/node_modules/.bin:$PATH"
export WHATSAPP_DRIVER=fake PUSH_DRIVER=fake STORAGE_DRIVER=local
node -v
pnpm -v
git status -sb
docker compose ps
node --env-file=.env --input-type=module - <<'JS'
const roles = {TEST_DATABASE_URL:"app_user",TEST_DATABASE_ADMIN_URL:"app_admin",TEST_DATABASE_MIGRATE_URL:"app_owner"}
for (const key of [...Object.keys(roles), "REDIS_URL"]) {
  const u = new URL(process.env[key])
  if (!["localhost","127.0.0.1","[::1]"].includes(u.hostname) || u.search || u.hash ||
      (key === "REDIS_URL" ? u.protocol !== "redis:" || u.port !== "63799" :
       u.port !== "54329" || u.pathname !== "/driving_school_test" || u.username !== roles[key])) throw Error(key)
}
console.log("Local test targets verified")
JS
pnpm verify
```

Expect Node v26.14.0, pnpm 9.15.9, the M6 branch, healthy Postgres and Redis, the verification line and all checks passing. Run focused checks sequentially because the DB, API and worker suites share `driving_school_test`. After **each** step run `pnpm verify` and record its results, time in IST, files touched and any changes in Progress, Surprises, Decision Log and Outcomes. Add a dated revision note at the bottom if the plan changes.

After Step 1 edits run the shared suite and verify the workspace.

```sh
pnpm --filter @ds/shared test
pnpm verify
```

Create a fresh disposable pair for Step 2 before changing the M5 schema. Repeat this setup with new containers and a new private directory for a clean deployment, web and Android separately. Use a dedicated shell each time. Stop if ports are occupied. Never adopt existing containers. Repeat the probes until initialization has finished and they return `1` and `PONG`.

```sh
umask 077
m6_private=$(mktemp -d)
m4_files="$m6_private/storage"
mkdir -m 700 "$m4_files"
m4_pg=$(docker run --rm -d -p 127.0.0.1:54339:5432 --tmpfs /var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
m4_redis=$(docker run --rm -d -p 127.0.0.1:63809:6379 redis:7-alpine)
docker exec "$m4_pg" psql -U postgres -d driving_school -Atc 'SELECT 1'
docker exec "$m4_redis" redis-cli ping
source scripts/m4-disposable.sh
m4_disposable db:migrate
m4_disposable db:seed > "$m6_private/demo"
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
```

The helper checks both temporary mappings, selects port 54339 for the development and shadow databases and 63809 for Redis, and forces local files and fake drivers in child processes. Expect two schools, each with three payments, one void, four snapshots and counters 1/2. Preserve the first pair for the M5 → M6 upgrade. Run the following commands at the indicated points.

```sh
# Step 2, once on the M5 pair after editing schema.prisma
m4_disposable db:migration:new -- --name m6_fee_reports
cat packages/db/prisma/migrations/*_m6_fee_reports/migration.sql
# Review, extend and read the complete SQL again before applying
cat packages/db/prisma/migrations/*_m6_fee_reports/migration.sql
pnpm db:generate
m4_disposable db:migrate
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
m4_disposable db:seed > "$m6_private/reseed"
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
pnpm db:migrate -- --test
pnpm --filter @ds/db test test/rls.test.ts test/schema-guard.test.ts
pnpm verify
```

Verify an unchanged M5 inspection before and after reseed. Stop the pair as below. Repeat the disposable setup on an empty server and expect all seven migrations and the same inspection to pass. The `add-tenant-table` and `verify-change` skills call for a reset to prove clean migration. Never reset the normal database at 54329. Use the fresh deployment proof as in M5. Only with separate, explicit reset consent could `m4_disposable db:reset > "$m6_private/reset-log"` run on a verified throwaway instance. Record which proof was run.

```sh
# Step 3, run the API check before registration and again afterward
pnpm --filter @ds/api test src/modules/owner/fee-reports
pnpm --filter @ds/db test test/fee-reports.test.ts
pnpm --filter @ds/api test src/modules/owner/fee-reports src/modules/owner/guards.test.ts
pnpm verify
# Step 4, after adding exceljs to the worker manifest
pnpm install
# Only if Chromium is missing
pnpm --filter @ds/worker exec playwright install chromium
pnpm --filter @ds/integrations test
pnpm --filter @ds/worker test src/reports src/receipts
pnpm verify
# Step 5
pnpm --filter @ds/api test src/modules/owner src/plugins/school-context.test.ts
pnpm --filter @ds/worker test
pnpm --filter @ds/integrations test
pnpm verify
# Step 6
pnpm --filter @ds/app test
pnpm build
pnpm verify
# Step 7, after walkthroughs
pnpm install --frozen-lockfile
pnpm build
pnpm verify
git diff --check
git status -sb
```

Expect focused tests to pass after each implementation, six successful builds including the web export, lint, six typechecks and all tests green. Provision Chromium before tests if missing. Run tests offline. Inspect new files separately since ordinary `git diff` omits them.

## Validation and Acceptance

First run `returns April collections without the void` with a signed-in owner and the three demo-equivalent payments before registering the route. Expect 404 instead of 200. After registration the identical request must yield 200, 175000 paise, one valid receipt and one separate void. Use `apps/api/src/modules/owner/fixtures.ts`, `buildApp().inject()`, the test clock and actual PostgreSQL as `app_user`. Include these named tests in the focused suites above.

| Test | Observable result |
| --- | --- |
| `maps every quarter to its FY` | Q4 2025-26 covers 01 Jan–31 Mar 2026. Q1 starts 01 Apr. Exercise 30 Jun, 01 Jul, 30 Sep, 01 Oct, 31 Dec, 01 Jan, leap February, Kolkata midnight, bad dates and wrong FY suffixes. Expect 28–31, 3 or 12 buckets. |
| `reconciles all valid receipts once` | Cash plus UPI, course sums and buckets equal the valid total. Cover mixed modes, first and later payments, backdating, ₹0.01, totals above int32, duplicate course names, renames, archives, legacy files, pending and failed renders, no rows and void-only periods. A next-year void changes the original period. Home agrees for the current month. |
| `keeps report pages and exports consistent` | With more than 100 tied rows, 25 by default and 100 maximum, page through both statuses without repeats. Bad limits give 400. Missing, foreign or out-of-range cursors give 404. Race a payment or void between aggregate and detail reads. Each snapshot reconciles and a refreshed view reflects the change. |
| `isolates report exports and every owner operation` | Forced RLS, both policies, composite requester FK and checks hold. An unscoped query sees zero rows. Cross-school inserts fail. School A cannot read, update or delete B's rows. Every endpoint covers 401, trainer and admin 403, version 426, invalid and injected fields 400, distinct two-school results and foreign IDs 404. No trainer response or alert exposes money. |
| `publishes one export only after commit` | Active, expired, cutoff-past and suspended owners can read, export, poll and download. Ordinary school writes remain forbidden when read-only. Race identical UUIDs and lose a response. Observe one row, audit and publication, 202 then 200 with the same ID. Changed input gives 409. Rollback yields none. |
| `recovers lost and competing export jobs` | Simulate Redis loss, no early recovery through 120 seconds, stale claim takeover, crash after upload, duplicate and delayed jobs, exhausted attempts and retained failed jobs. One surviving artifact or one failure and owner-only fake alert. Re-registering and restoring the scheduler in `apps/worker/src/heartbeat.test.ts` never duplicates scans. Call handlers directly with fakes elsewhere. |
| `exports the whole report safely in both formats` | Read the XLSX back with ExcelJS and parse actual Chromium output with pdf-parse. Assert exact sheets, numeric ₹ cells, dates, totals, all rows beyond page one, distinct void sections, long and Indian names, literal formula-like text, escaped markup and absence of private fields. Check first and last PDF pages and readable headers. |
| `expires and removes only the intended export` | Local and injected S3 tests cover foreign keys, traversal, symlinks, bad metadata, digest and version mismatch, conditional writes, encryption, MIME, attachment, no-store and short links. At 23 h 59 min a new link lasts at most 60 seconds. At 24 h status is expired, download is 410 even on delete failure. Retry removes the exact version. Repeated cleanup leaves other exports, logos and both receipt copies unchanged. |
| `shares only the selected ready report` | App render and file mocks exercise period and tab changes, pagination, no stale data, read-only access, offline retry, double tap, polling stop, logout, failed and expired states, URL renewal, Blob revocation, correct native attachment type, cancellation and cache-file removal. M5 downloads still work. |

**Walkthrough setup.** Use the disposable setup above from scratch for each client with all migrations and the unchanged demo seed. From its shell start the following processes. Use the password in the private `$m6_private/demo` seed output for the demo owner accounts. Never print it or capture login fields.

```sh
export CLOCK_OVERRIDE=2026-04-04T10:00:00+05:30
m4_disposable --filter @ds/api dev &
m4_disposable --filter @ds/worker dev &
jobs -l
curl -fsS http://127.0.0.1:4104/health
```

Expect `{"status":"ok"}`. In a separate persistent root shell run `scripts/android-emulator.sh metro 4104 8084`. This starts Metro alone. Keep the API at localhost:4104. Use API status for the export lifetime, since the development override freezes server time independently of the device clock. Use injected advancing clocks for expiry tests.

**Web.** In a private browser at http://localhost:8084 sign in as `owner1@example.test`. Home should show ₹1,750 this month. Open Fee collection. Compare all of the following with the unmodified seed.

| Selection | Expected result for Deccan |
| --- | --- |
| April 2026 | ₹1,750 collected, ₹0 cash, ₹1,750 UPI, one valid receipt. 01 Apr has Diya Demo, Automatic car, `DECCAN/2026-27/0001`. The other 29 days contribute zero. Voided has Kabir Demo, ₹500 UPI paid 02 Apr, `DECCAN/2026-27/0002`, reversed 03 Apr. |
| FY 2025-26 Q4 | Jan ₹0, Feb ₹0, Mar ₹1,000 cash. One receipt for Aarav Demo, Manual car, `DECCAN/2025-26/0001`, paid 31 Mar. |
| FY 2026-27 Q1 and Yearly | Apr ₹1,750 and every other month zero, with three and twelve monthly rows respectively. The April void is separate in both. |
| February 2026 | Zero counts, ₹0, 28 zero days and empty lists. |

Return to April. Export Excel and PDF in turn. Observe pending then ready and download both. Check Summary and Receipts in local Excel if available, including ₹1,750 and the excluded ₹500, and inspect the PDF for the same split and legible rows. Independently parse both downloaded files locally. Record any missing Excel or Google Sheets visual check separately from the automated readback. Sign out and sign in as `owner2@example.test`. Expect KONKAN numbers only. Sign out and clean up before Android.

**Android.** Follow `docs/ANDROID.md` on the fresh second walkthrough. Run `scripts/android-emulator.sh run` in its own long-lived session, then `scripts/android-emulator.sh status` and `scripts/android-emulator.sh open 4104 8084`. Require DrivingSchoolTest at emulator-5580. Route every Android action through this helper. Never enumerate devices, use a USB fallback, touch the Moto G54 or its forwards, or invoke Expo's automatic Android launcher. Use private captures without credentials. As the first demo owner repeat April, Q4 and Yearly on the small screen. Open the share sheet for each format, confirm the expected file and extension, then dismiss without selecting a recipient. Sign out. No physical device access without fresh explicit permission for necessary final acceptance.

## Idempotence and Recovery

Generate the migration once, review before deployment and never edit applied SQL. Deployment and demo reseeding are repeatable on the scoped pair. If rehearsal fails, discard only that pair and retry from fresh instances. To roll back application changes stop new export creation, drain or preserve pending jobs and keep an expiry cleanup path. Leave the additive table and compatible check in place. Correct shared schema issues with a reviewed forward migration. Never drop payment history or reset a shared database.

Use the export UUID as the BullMQ job ID. Only requeue missing pending work older than two minutes. Leave waiting, delayed and active jobs alone. Before reconciling retained failures verify the name and both IDs, then condition updates on unchanged status, claim ID and time. A stale worker cannot finalize, fail or remove another attempt's file. If a publish succeeded before a database failure, validate the existing object's school, export ID, request parameters, timestamps, format and content digest before adopting the original bytes. Never assume another render produces the same digest. Fail closed on mismatch.

Cleanup uses the known export path only. Deny access at expiry independently of cleanup. Track deletion until confirmed, treat verified absence as success and retry temporary failures. Cover failed or interrupted publications, including a late stale upload. Never let a retry extend expiry or turn an expired request into a new export. Use a fresh UUID for a deliberate new file. For S3 delete the exact stored version so the bytes are removed even when versioning is enabled.

After each run sign out and, for Android only, run `scripts/android-emulator.sh stop`. Stop Metro and only this shell's API and worker processes with `jobs -l`, `fg %N` for each observed job and Ctrl-C. Verify both mappings before stopping only the two containers created here. Remove only this run's private artifacts after recording sanitized evidence.

```sh
docker port "$m4_pg" 5432/tcp | grep -qx '127.0.0.1:54339' &&
  docker port "$m4_redis" 6379/tcp | grep -qx '127.0.0.1:63809' &&
  docker stop "$m4_pg" "$m4_redis"
unset CLOCK_OVERRIDE
```

## Artifacts and Notes

2026-12-23 22:34 IST. Final frozen install and Prisma generation succeeded. All six builds and all six typechecks passed. Biome checked 286 files. Test results of 21 shared, 13 integrations, 49 app, 76 DB, 80 API and 51 worker sum to 290. PostgreSQL integration targets were confirmed as driving_school_test. Verified the 25,001-payment and 16 MiB overflow cases, delayed publications and interrupted cleanup. Reviewed 40 tracked changes and 31 new files, with zero staged. Confirmed tenant scope, tagged SQL, forced RLS and composite keys, the validated push check replacement, immutable receipts, integer-paise arithmetic, post-commit job boundaries, trainer denial, private downloads, and unchanged environment requirements. No live integrations or real recipients.

2026-12-23 22:34 IST. Native acceptance passed in Expo Go on DrivingSchoolTest emulator-5580 with an independent seed. Verified April and FY 2026-27 at ₹1,750 UPI, January–March 2026 at ₹1,000 cash, and the separate ₹500 void. Observed the PDF filename in the chooser, the XLSX MIME in the Android share intent and the .xlsx grant from Expo's file provider. Dismissed both without sending. Parsed the corresponding XLSX and three-page PDF locally. Signed out and stopped the emulator, Metro, worker, API and both disposable containers. Removed the five private rehearsal and acceptance folders. No physical device access.

2026-12-23 21:32 IST. Web acceptance passed in fresh local Chromium on localhost:8084. Checked Deccan April, both receipt tabs, Q1, Q4, Yearly, empty February, the narrow picker and a sign-out followed by Konkan. No browser exceptions. Verified 9,088-byte XLSX and 19,636-byte PDF. The three-page PDF, ExcelJS readback and independent LibreOffice Calc rendering showed the expected ₹1,750 UPI and excluded ₹500. Signed out and stopped this pair.

2026-12-23 20:15 IST. The April API test first reported 'expected 404 to be 200'. With the route registered it returned 200 and 175000 paise from exactly one receipt. A separate database test paged 1,102 rows and tested the full worker read.

Baseline observed on 23 Dec 2026 at `3ab35f1`. Biome checked 257 files, six typecheck tasks succeeded and six uncached test tasks passed. DB 70, API 70, worker 33, app 39, shared 18 and integrations 9 total 239. All three local test URLs target `driving_school_test` with their expected roles. No baseline migration or walkthrough was required.

April totals from the demo payments, in integer paise.

```json
{"collectedPaise":175000,"cashPaise":0,"upiPaise":175000,"receiptCount":1,"voidCount":1}
```

Append red-to-green evidence, migration results, file checks, cleanup, walkthrough findings and review notes here. Keep credentials, signed links and private captures out of the repository.

## Interfaces and Dependencies

Implemented HTTP contract under `/v1/owner`. Use `permissions.viewFeeReports = ["owner"]`, strict schemas from `@ds/shared/contract`, ISO calendar dates and UTC timestamps. The view determines the canonical period string. Monthly uses `2026-04`, quarterly `2025-26-Q4` and yearly `2026-27`. Derive all date bounds server-side.

| Method and path | Input and result |
| --- | --- |
| GET `/fee-reports` | `feeReportQuerySchema` → 200 `feeReportSchema`. Example `?view=monthly&period=2026-04&status=valid&limit=25`. |
| POST `/fee-reports/exports` | Empty query and `requestExportSchema` → 202 `exportStateSchema` or 200 on exact replay. |
| GET `/fee-reports/exports/:id` | UUID and empty query → 200 `exportStateSchema`. |
| GET `/fee-reports/exports/:id/download` | UUID and empty query → 200 `exportDownloadSchema`. Only this action returns a link or bytes. |

Use the standard error envelope. Reuse `INVALID_INPUT`, `NOT_FOUND`, `REQUEST_CONFLICT` and `SERVICE_UNAVAILABLE`. Add 409 `REPORT_NOT_READY`, 409 `REPORT_FAILED` and 410 `REPORT_EXPIRED`. Keep unknown and foreign identifiers indistinguishable.

```ts
type Period = { view: "monthly" | "quarterly" | "yearly"; period: string }
type Range = { start: string; endExclusive: string; buckets: string[] }
type FeeReportQuery = Period & { status: "valid" | "void"; cursor?: string; limit: number }
type Totals = { collectedPaise: number; cashPaise: number; upiPaise: number; receiptCount: number }
type Summary = Period & Totals & {
  start: string; endExclusive: string; voidCount: number
  breakdown: (Totals & { bucket: string })[]
  courses: (Totals & { courseId: string; courseName: string })[]
}
type ReportRow = {
  id: string; receiptNo: string; paidOn: string; studentName: string; courseName: string
  amountPaise: number; mode: "cash" | "upi"; status: "valid" | "void"; voidedAt: string | null
}
type FeeReport = Summary & { items: ReportRow[]; nextCursor: string | null }
type ReportDocument = Summary & { schoolName: string; asOf: string; valid: ReportRow[]; voided: ReportRow[] }
type Format = "xlsx" | "pdf"
type RequestExport = Period & { format: Format; clientRequestId: string }
type ExportState = Period & {
  id: string; format: Format; status: "pending" | "ready" | "failed" | "expired"
  asOf: string | null; expiresAt: string | null
}
type ExportDownload = { filename: string; format: Format } &
  ({ kind: "local"; base64: string } | { kind: "s3"; url: string; expiresAt: string })
type ReportJob = { schoolId: string; exportId: string }
type ExportMetadata = Period & {
  exportId: string; format: Format; asOf: string; publishedAt: string; sha256: string
}
type ExportStore = {
  putIfAbsent(key: string, bytes: Uint8Array, metadata: ExportMetadata): Promise<"stored" | "exists">
  read(key: string): Promise<{ bytes: Uint8Array; metadata: ExportMetadata; versionId?: string }>
  remove(key: string, versionId?: string): Promise<void>
  resumeRemoval?(key: string): Promise<void>
}
type S3Exports = ExportStore & { signGet(key: string, seconds: number, versionId: string, signingDate?: Date): Promise<string> }

feeRange(period: Period): Range
feeReport(tx: Tx, query: FeeReportQuery): Promise<FeeReport>
reportDocument(tx: Tx, period: Period, at: Date): Promise<ReportDocument>
requestExport(tx: Tx, input: RequestExport, who: Actor): Promise<{ created: boolean; result: ExportState }>
exportState(tx: Tx, id: string, at: Date): Promise<ExportState>
downloadExport(req: FastifyRequest, id: string): Promise<ExportDownload>
enqueueReport(tx: Tx, job: ReportJob): void
exportStore(schoolId: string): ExportStore | S3Exports
renderWorkbook(doc: ReportDocument): Promise<Uint8Array>
renderReportPdf(doc: ReportDocument): Promise<Uint8Array>
exportReport(job: ReportJob, deps?: ReportDependencies, finalAttempt?: boolean): Promise<void>
sweepReports(queue: ReportQueue, at: Date, storage?: (schoolId: string) => ExportStore): Promise<void>
useFeeReport(period: Period, status: "valid" | "void"): UseInfiniteQueryResult<InfiniteData<FeeReport>>
useExportState(id: string | null): UseQueryResult<ExportState>
openExport(file: ExportDownload, active: () => boolean): Promise<void>
```

Default query status to valid and limit to 25. The bucket field is the first date in each bucket. Use `reportJobSchema` for the IDs-only `report.export` payload. `ReportDependencies` supplies `now`, `exportStore`, `renderWorkbook` and `renderReportPdf` with the above functions' types. Use `type ReportQueue = Pick<Queue, "add" | "getJob">` from BullMQ. Extend the existing transaction options with `isolationLevel?: "RepeatableRead"` and pass optional `{ timeoutMs?: number; operation?: string; isolationLevel?: "RepeatableRead" }` as the second argument to `req.withSchool<T>(fn, options?)`. Use `fees.report` and `fees.export` as operation labels.

Prisma `ReportExport` maps to `report_exports`. Required columns are `id uuid` (primary key), `school_id uuid`, `requested_by uuid`, `client_request_id uuid`, `view text`, `period text`, `format text`, `status text` default pending, and `created_at timestamptz(6)` default now. Nullable fields are `claim_id uuid`, `claimed_at`, `as_of`, `published_at`, `expires_at`, `deleted_at` (all timestamps use timestamptz(6)), `file_key text`, `sha256 text` and `version_id text`. Use camelCase Prisma fields, explicit SQL mappings, the school FK and composite `(school_id, requested_by) → users(school_id, id)`. Enforce unique school/ID and school/request UUID pairs, unique file key, indexes on school/requester, school/status/created time and school/expiry. Check allowed views, formats and states, paired pending claims, complete ready metadata and expiry exactly 24 hours after publication. Compute expired status at read time even before the sweep records it. File key is `schools/{schoolId}/exports/{exportId}.{format}`. Validate safe download filenames and matching MIME and extension. Require a version ID for S3 deletion.

The only new external production package is `exceljs` in `@ds/worker` under ADR-006. The integrations package imports the shared metadata contract via the existing `@ds/shared` workspace package. Reuse Playwright, bundled fonts, dev-only pdf-parse, existing AWS SDK and presigner, BullMQ, Zod, TanStack Query and SDK-matched Expo modules. No new environment variables, live cloud resources or changes to the M5 receipt contract.

2026-12-23 revision. Documented the in-memory limits, interrupted cleanup recovery and the AOSP single-handler sharing check after validating the actual behavior. The owner-facing report scope is unchanged.
