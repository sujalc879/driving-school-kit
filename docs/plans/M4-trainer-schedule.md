# M4: Run the daily schedule and record lessons in the trainer app

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

Suresh opens Today on his phone, sees Ravi at 7:00 AM, ticks a lesson and can undo it for 60 seconds, even if it finished the course. He can mark an absence without using a lesson or call Ravi and change their schedule. He sees only his own students and no financial data. The owner sees those changes on Schedule and can move or cancel clashes from Home. The same flows work on web. Each night the worker fills the next seven working days. M4 records delayed message rows and fake pushes. No student message or real device notification leaves the system.

## Progress

- [x] (2026-12-21 18:51 IST) Checked clean main, ran `git pull --ff-only origin main` and created `m4-trainer-schedule` at `10e6cff`.
- [x] (2026-12-21 18:54 IST) Read root and package AGENTS.md, docs/PLANS.md, docs/ARCHITECTURE.md, docs/DECISIONS.md, docs/BUILD_GUIDE.md, docs/RESEARCH_NOTES.md, the M0–M3 ExecPlans and the verify-change, add-api-endpoint and add-tenant-table skills. Traced M3 booking, calendar and reassignment paths.
- [x] (2026-12-21 18:55 IST) Started existing Compose services, checked the three test database targets and fake drivers and ran `pnpm verify`. All 129 M3 tests passed.
- [x] (2026-12-21 19:00 IST) Wrote and reviewed `docs/plans/M4-trainer-schedule.md`, the only file touched. Checked all five scope items and five walkthroughs against the build guide. Repeated `pnpm verify` with all 129 tests passing.
- [x] (2026-12-21 19:06 IST) The owner approved the M4 plan and decisions and requested implementation in a new thread. Recorded approval in `docs/plans/M4-trainer-schedule.md`.
- [x] (2026-12-21 19:11 IST) Step 1. Add protected storage, disposable fixtures and schema tests. packages/db prisma schema and 20261221134000 migration, seed/m4.ts, test/{tables,rls.test,schema-guard.test}.ts and architecture/ADR-024. Two guarded resets passed, 39 focused and 131 full tests passed.
- [x] (2026-12-21 19:12 IST) Step 2. Extend M3 scheduling and availability for effective dates and single-class edits. packages/db/src/{calendar,index,session-changes}.ts, test/session-changes.test.ts and owner/students/service.ts. Shared candidate lookup reaches M3 free slots and generation. 6 scheduling, 16 owner and 132 full tests passed.
- [x] (2026-12-21 19:19 IST) Step 3. Wire nightly and on-demand generation and the fake push worker. apps/worker/src/{schedule,schedule.test,push,index,heartbeat.test}.ts, api/src/plugins/after-commit.ts, integrations/src/push/fake.ts, manifests, turbo.json and lockfile. Offline install, 4 focused and 133 full tests passed.
- [x] (2026-12-21 19:21 IST) Step 4. Add scoped trainer reads, owner attention and regeneration. shared/src/contract/{trainer,class-actions,index,auth}.ts, errors.ts, apps/api/src/modules/trainer/*, server.ts and tsconfig.build.json. Authenticated Today failed 404 before registration then passed. 16 focused and 134 full tests passed.
- [x] (2026-12-21 23:21 IST) Step 5. Implement tick, undo, completion and delayed message rows. apps/api/src/modules/{ticks/*,trainer/request.ts,owner/trainers/service.ts} and server.ts. Seven focused tests passed, including audit rollback, 59.999 and 60 seconds, conflicting restorations and void exclusion. pnpm verify passed 143 tests including two push tests.
- [x] (2026-12-21 23:32 IST) Step 6. Add absence, call-first changes and owner push events. API class-actions, trainer/service, owner services, push.test, school-context and after-commit, db scheduling helpers and tests, shared class-actions, worker push and schedule. 12 DB, 24 API and 8 worker checks passed. pnpm verify passed all 166 tests.
- [x] (2026-12-21 23:32 IST) Step 7. Build trainer and owner screens and client tests. apps/app/app trainer and owner routes, root layout, src/{auth,ui/forms,api/hooks,owner/attention,trainer}. Expo SDK 58 references checked. pnpm --filter @ds/app test passed 22 tests, pnpm build and pnpm verify passed all six packages with 166 tests.
- [x] (2026-12-21 23:43 IST) Step 8 web. Ran the 25-lesson, three-lesson shared-class and ordinary three-day flows with headless Chrome. Checked owner resolution both ways, override, double regeneration and isolation. Confirmed skipped messages and recorded fake events in seed/m4.ts inspect.
- [x] (2026-12-21 23:55 IST) Step 8 review fixes. packages/shared/src/contract/class-actions.ts, apps/api/src/modules/class-actions/{service,actions.test}.ts, apps/worker/src/{schedule,schedule.test}.ts, apps/app/src/api/hooks/{trainer,class-actions}.ts and src/trainer/{change-form,checklist,undo}.tsx and classroom.test.ts. The omitted expectedSlot regression returned 200 before the change and 400 afterward. Passed 5 API, 12 worker, 15 shared and 11 focused app tests.
- [x] (2026-12-21 23:59 IST) Registered the Android 15 ARM64 AVD, installed verified Expo Go and restarted with Apple M4 graphics. scripts/android-emulator.sh connected both loopback ports. Repeated the web scenarios after fixes. Checked 35, 18 and 19 trainer responses respectively, including Today, without financial keys.
- [x] (2026-12-22 00:02 IST) scripts/android_smoke.py verified first login, password change, Today and a dated tick on the emulator. Updated AGENTS.md, README.md, docs/ARCHITECTURE.md and docs/DECISIONS.md.
- [x] (2026-12-22 00:10 IST) DrivingSchoolTest exercised tick, expiry on remount, undo, re-tick, My students, day change, absence, dialer dismissal, move, cancel and effective date. Owner Chrome confirmed Android changes in day and week views, resolved Ajay's clash, regenerated twice, did override and undo, and checked school two. Checked the two fake events. Used scripts/m4-disposable.sh to verify both temporary container IDs and loopback ports.
- [x] (2026-12-22 00:12 IST) Android shared-class finish. Checked the second-lesson prompt, declined once, then confirmed. Inspected completed status and Wednesday's course_completed cancellation before undo, then active status and two completed lessons, Tuesday still completed, Wednesday scheduled and two skips with reason undone. Ravi was back in My students.
- [x] (2026-12-22 00:15 IST) Wrote docs/ANDROID.md and updated docs/BUILD_GUIDE.md. Checked wrong-name refusal using a stubbed emulator console and tried invalid ports and target overrides. pnpm verify passed 174 tests. Reviewed the API, app, worker, SQL and untracked files against root rules.
- [x] (2026-12-22 00:16 IST) Android ordinary three-day finish. The third tick completed the course on Wednesday. Undo restored the active enrollment, two dated lessons, Wednesday’s 7 AM booking and both final skips. Ravi appeared again in My students.
- [x] (2026-12-22 00:17 IST) Ran scripts/android_smoke.py against a fresh 25-lesson fixture. It signed out after Undo. Read-only inspection showed zero ticks, seven scheduled classes and one undone message.
- [x] (2026-12-22 00:19 IST) Android owner cancelled Ajay’s clash with acknowledgement, selected Suresh and moved Ravi’s class to 5 PM. Schedule showed 5:00–5:30 PM before the requested pause.
- [x] (2026-12-22 00:25 IST) Resumed the same disposable fixture and cold-booted DrivingSchoolTest. Opened Ravi’s profile, regenerated twice, confirmed zero new classes and clashes both times, opened the owner override, ticked lesson 1, undid it and signed out. Stopped, cold-booted again, reconnected and reopened at Sign in. The interrupted hierarchy capture did not recur.
- [x] (2026-12-22 00:26 IST) Step 8 complete. Reviewed the full change and scripts, updated docs/plans/M4-trainer-schedule.md and ran 13 focused API tests with deprecation tracing. pnpm build, pnpm verify (174 tests) and git diff --check passed. Inspected git status -sb. Stopped this run’s processes and verified temporary containers only. Original Compose service IDs and mount sources matched the baseline. Postgres accepted connections, Redis returned PONG and .env matched its checksum.

- [x] (2026-12-22 00:31 IST) Follow-up on pg deprecation. Reproduced the warning with four checklist relations on one transaction connection in packages/db/test/rls.test.ts. Enabled pg pipelining in packages/db/src/client.ts. Updated packages/db/package.json and pnpm-lock.yaml minimums to match the already installed driver and types, plus docs/ARCHITECTURE.md and docs/DECISIONS.md. The offline frozen lockfile check and 70 focused tests passed with deprecations treated as errors.

- [x] (2026-12-22 00:32 IST) Post-fix pnpm build and pnpm verify passed across all six packages. All 175 tests ran uncached with zero occurrences of the pg queue warning. git diff --check passed. The .env checksum, Compose service IDs and mounts still match the baseline.

- [x] (2026-12-22 00:36 IST) Opened [PR #6](https://github.com/sujalc879/driving-school-kit/pull/6) from m4-trainer-schedule. Reviewed the migration, API, worker, client and emulator helpers. GitHub Actions passed on the initial revision. GitGuardian flagged the smoke login script in the original commit.
- [x] (2026-12-22 00:42 IST) Fixed two review findings in apps/api/src/modules/ticks/{service,undo,ticks.test}.ts, packages/db/src/session-changes.ts, apps/app/src/api/hooks/class-actions.ts and apps/app/src/trainer/{checklist.tsx,classroom.test.ts}. Updated flow E in docs/ARCHITECTURE.md. The focused API and app suites passed 18 and 14 tests. All six packages built and passed typechecks. All 182 tests ran uncached and passed, with no pg deprecation. git diff --check passed.

## Surprises & Discoveries

An enrollment can change trainers during an owner's Undo window. The completed class retains the earlier trainer. The original Undo lookup returned 404 in all three regression cases. A separate render test showed a pending checklist read could consume the whole Undo window. The new tests exercise delayed reads and HTTP 403, 404 and 503.

GitGuardian reported a generic password in scripts/android_smoke.py at 6c0a91a. Inspection found a runtime UUID from the private fixture and a replacement generated with Python secrets. The revised helper validates a canonical version 4 UUID. Mocked input tests rejected six malformed fixtures and accepted two valid runs with different random replacements. GitGuardian also checks prior commits in the PR.

Tracing the non-failing pg 8.23.1 deprecation during the owner walkthrough and focused API tests located overlapping queries in Prisma 7.10.1’s query interpreter through PgTransaction.performIO. No application-level parallel query on the same transaction was found in the new handlers. Recheck the adapter before upgrading to pg 9. A single Prisma read was sufficient to trigger it. See the pipelining follow-up below.

The system image and platform registered after extraction. The emulator required Android CLI package registration before AVD creation. The runner reaps detached jobs, so use the helper's run mode in a persistent session. Android's UI hierarchy can be busy during the countdown.

A fixed CLOCK_OVERRIDE and repeated fixture logins triggered the expected login rate limit. Replaced only the disposable Redis after pausing services and checking its queues. Leave rate limits enabled and use fresh disposable pairs per independent run.

A failed BullMQ job retains the same ID a later enqueue would use. A final database outage could leave its push event pending forever. The recovery scan now checks failed jobs and compares the claim before reconciling.

A repeated API test hit a globally unique fixture phone. Replaced it with trainerPhone(). The owner edit test also caught reusing the UUID of a different operation. Each new intent now has its own ID.

On resuming, both temporary containers and logs were gone. Started the existing Compose services without recreating them and checked all three test URLs. Recreated disposable services on 54339 and 63809. USB detection and ADB confirmed the Moto with Expo Go 58.0.6. The first full Step 5 run caught formatting during a parallel scheduling edit. The rerun passed.

Prisma create-only refused a noninteractive uniqueness warning. Used prisma migrate diff against the disposable instance and removed an unrelated default alteration. The schema guard initially detected all five additional composite links. Added them to its expected inventory. Prisma required and received renewed consent for resets on 54339 only.

At the M3 baseline `packages/db/src/calendar.ts` read `slotStart` once for the whole window. Replacing it immediately would move earlier bookings after a calendar refresh. `packages/db/src/free-slots.ts` takes the current course length and can exclude a whole enrollment. A one-off move must use the copied duration and keep sibling classes busy.

The initial migration's `class_sessions_generated_date_key` includes cancelled rows. Reopening an original date needs an update. The `no_trainer_overlap` constraint protects scheduled and completed intervals, including a completed class whose lesson can still be undone.

`apps/api/AGENTS.md` calls for `afterCommit`. At the M3 baseline the helper was absent and `apps/worker/src/index.ts` started only the heartbeat. M4 added both the helper and the classroom worker. The test suites share tables, as recorded in the M3 plan. A new worker DB suite needs to run serially with them.

`packages/shared/src/time.ts` freezes development time at `CLOCK_OVERRIDE`. Test the precise undo boundary with the injected clock. A normal three-day finish can have no later class left to restore, so also finish two lessons in one class.

## Decision Log

2026-12-22. The owner authorized PR review and a merge into main conditional on passing checks and a satisfactory review. M5 remains a separate milestone.

2026-12-22. Apply ADR-024 to owner replay and Undo even after reassignment. Keep actor and tenant checks, preserve elapsed class history and check future conflicts under the school lock. Apply the confirmed tick response immediately in the identity-scoped checklist cache and refresh the server schedule in the background.

2026-12-22. Follow ADR-026 for independent relation reads on a transaction connection. Preserve the sequential awaits for tenant setup, locks and dependent queries. Keep the locked pg 8.23.1 runtime. The owner authorized committing and pushing M4 on the existing branch after investigation.

2026-12-22. Resume the existing isolated 25-lesson fixture after the pause. The persisted 5 PM move and zero completed lessons established the owner test baseline without a reset. Retain the verified emulator installation and stop the guest after acceptance.

2026-12-22. Use DrivingSchoolTest as the default Android target under the owner's revised directions. The earlier Moto authorization is superseded. Leave existing phone forwards alone. No personal device inspection without fresh permission. See docs/ANDROID.md.

2026-12-22. ADR-025 supersedes the initial optional daily precondition below. Both the trainer and owner send the effective slot. A missing value permits a blind overwrite. Compare it under the school lock after replay lookup. Reconcile retained push failures without deleting dead letters. The app takes the earliest observed deadline per tick in the identity-scoped query cache, including across resume. A new app process uses server time again.

2026-12-21. Calendar reconciliation returns distinct affected trainer IDs and class changes return a boolean so unchanged saves suppress pushes. Return the effective time for daily availability. The app echoes it as expectedSlot so a concurrent edit is detected even when the source class predates the change. The initial compatibility allowance was superseded by ADR-025. Retain the authorized trainer throughout availability lookup.

2026-12-21. Record completion reversals against the exact audit receipt. A course can finish twice at the same clock value after undoing a different lesson. The audit determines which cancellation set to restore independently of message state.

The owner approved these decisions on 2026-12-21.

| Decision | Rationale | Date |
| --- | --- | --- |
| Keep the base slot and add dated changes. The latest effective date wins until the next change. Replace a same-date choice with an audited update. Recalculate all affected future scheduled dates and preserve agreed one-off moves. | Reruns and holidays must respect older bookings, cancellations and dates beyond the current window. | 2026-12-21 |
| Give each tick a server UUID. Only its author may undo before the 60-second deadline. Give owners an explicit, audited checklist override under the same rules. | A retry cannot undo a newer tick. Owners can correct their own entry without unrestricted history editing. | 2026-12-21 |
| Accept an extra lesson with no eligible class today. Confirm a second tick in the same class, including a second unscheduled lesson that day. Count completed lessons independently of sequence. | Trainers can teach out of order without an accidental second tap consuming a lesson. | 2026-12-21 |
| Save push events transactionally for the fake driver. Queue eligible message rows with deadlines, skip ineligible ones immediately and identify M4 rows separately. | An interrupted queue write can be retried. M7 WhatsApp and M8 push must never replay stale classroom updates. | 2026-12-21 |
| Regenerate synchronously on changes and on owner request. Reuse the same generator per enrollment at night. Use an isolated fixture for each course length. | Users see changes immediately, failed jobs retry independently and testing never shortens a real enrollment. | 2026-12-21 |

## Outcomes & Retrospective

PR review added seven passing regression cases. The former trainer and another school's owner still get 404. An owner can undo after reassignment and a busy replacement produces an actionable clash. Undo stayed usable after 55 seconds of delayed reads and a transient server failure. The follow-up used API, render and simulated fixture checks. The web and emulator walkthroughs below preceded these changes.

The new two-school regression failed before enabling pipelining and passed afterward. The focused run used NODE_OPTIONS=--throw-deprecation for 45 DB, 13 API and 12 worker tests. Each school got its own student, trainer, class and dated slot through the same tenant transaction. No warning filter or driver downgrade is involved. The final build exported the web app and verification passed all 175 tests without the pg warning.

Step 8. All five M4 acceptance checks passed in Chrome and on DrivingSchoolTest. The owner’s final override changed the displayed count from 0 to 1 and back to 0. The database retained all seven bookings, two undone message rows including the earlier smoke test, and exactly two recorded schedule-change events. The classroom queue had no waiting, active or failed jobs. No live messages or calls were made.

Review covered 41 tracked changes and 47 untracked files. Both new tables have forced RLS, both policies, scoped references, indexes and isolation tests. The additive SQL preserves overlap, checks, policies and partial indexes. Tenant access uses authenticated scope, with platform enumeration confined to scheduling. Reviewed tagged SQL, transaction-local audit and outbox writes, post-commit enqueue, message eligibility and deduplication, integer paise and trainer response boundaries. The only payment update in the additions voids a fixture and creates a separate receipt row. No exposed secrets, new application environment settings or unresolved blocking findings were identified.

The emulator is the default Android target. Physical acceptance remains outside this walkthrough. The frozen development clock can give a fresh app process the original deadline again. Production timing uses server time. The 59.999-second success and 60-second rejection were tested with an injected clock.

Step 7. apps/app/app trainer and owner routes, root layout, src/{auth,ui/forms,api/hooks,owner/attention,trainer}. Expo SDK 58 references checked. pnpm --filter @ds/app test passed 22 tests, pnpm build and pnpm verify passed all six packages with 166 tests.

Step 6. API class-actions, trainer/service, owner services, push.test, school-context and after-commit, db scheduling helpers and tests, shared class-actions, worker push and schedule. 12 DB, 24 API and 8 worker checks passed. pnpm verify passed all 166 tests.

Step 5. apps/api/src/modules/{ticks/*,trainer/request.ts,owner/trainers/service.ts} and server.ts. Seven focused tests passed, including audit rollback, 59.999 and 60 seconds, conflicting restorations and void exclusion. pnpm verify passed 143 tests including two push tests.

Step 4. shared/src/contract/{trainer,class-actions,index,auth}.ts, errors.ts, apps/api/src/modules/trainer/*, server.ts and tsconfig.build.json. Authenticated Today failed 404 before registration then passed. 16 focused and 134 full tests passed.

Step 3. apps/worker/src/{schedule,schedule.test,push,index,heartbeat.test}.ts, api/src/plugins/after-commit.ts, integrations/src/push/fake.ts, manifests, turbo.json and lockfile. Offline install, 4 focused and 133 full tests passed.

Step 2. packages/db/src/{calendar,index,session-changes}.ts, test/session-changes.test.ts and owner/students/service.ts. Shared candidate lookup reaches M3 free slots and generation. 6 scheduling, 16 owner and 132 full tests passed.

Step 1. packages/db prisma schema and 20261221134000 migration, seed/m4.ts, test/{tables,rls.test,schema-guard.test}.ts and architecture/ADR-024. Two guarded resets passed, 39 focused and 131 full tests passed.

## Context and Orientation

`docs/ARCHITECTURE.md` is authoritative. “Roles and permissions”, “Screens” (Trainer and Owner), “Key flows” D–G and “Data model (PostgreSQL)” define the behavior above. Flows A, H, J and L govern assignment notifications, disconnected accounts, read-only schools and holidays. “WhatsApp design” defines the two templates. See ADR-014, ADR-016 to ADR-018 and ADR-021 to ADR-026 in `docs/DECISIONS.md`. Stop and ask if code conflicts with the architecture. The scope and five user checks come from `docs/BUILD_GUIDE.md` M4.

An enrollment copies a student's trainer, fee, class duration and numbered lessons at admission. A session is a dated class. A tick completes one copied lesson. Several lessons can share one session. A `needs_attention` row is an unresolved clash that reserves no lesson capacity. `generated_for` identifies the original business date even after a move. Store instants as UTC timestamps and interpret days in Asia/Kolkata (IST). Read the clock from `@ds/shared/time` once per operation after acquiring locks.

`packages/db/src/client.ts` supplies `withSchool` and a transaction client (`Tx`). PostgreSQL Row-Level Security (RLS) filters rows to that school. Use only that client and tagged SQL. `apps/api/src/plugins/school-context.ts` derives the school from the authenticated session and locks its row on writes. Keep that order before enrollment, session and lesson locks. Each changed student, enrollment, lesson, session, slot and holiday gets a minimal before/after audit entry in the same transaction. Exclude contact details, message text and financial values from logs.

`apps/api/src/modules/owner/admissions/service.ts` already books at admission. `apps/api/src/modules/owner/students/lifecycle.ts` reassigns, archives and deletes. `apps/api/src/modules/owner/holidays/service.ts` and `apps/api/src/modules/owner/settings/service.ts` reconcile calendar changes. Preserve these paths. `apps/app/app/(trainer)/today.tsx` renders the assigned daily schedule behind the role guard. `apps/app/app/(owner)/schedule.tsx` provides the existing grid and phone list. The existing auth, version and password-change flow stays in place.

## Plan of Work

**Step 1. Storage and fixtures.** After approval update `docs/ARCHITECTURE.md` (data model, 18 to 20 tables, flows and screens) and append ADR-024 to `docs/DECISIONS.md` for the approved choices. Extend `packages/db/prisma/schema.prisma` as specified below. Create and inspect the additive migration in `packages/db/prisma/migrations/` before deploying anywhere. Follow `packages/db/AGENTS.md` and add-tenant-table for both tables. Preserve policies, partial indexes, checks, functions, triggers and the overlap constraint. Generate the client and extend `packages/db/test/rls.test.ts`, `packages/db/test/schema-guard.test.ts`, `packages/db/test/tables.ts` and test factories. Add `packages/db/seed/m4.ts` with seed modes 25 and 3 and read-only mode inspect on the verified disposable development instance. Create the fictional Monday–Saturday school-one scenario below using scoped transactions, audited records, generated temporary credentials and M3 generation. For a separate trainer create a busy 09:00 slot and use regeneration on a second enrollment for that time to produce one unresolved marker. Refuse to replace an existing enrollment. Leave ordinary seeds intact.

**Step 2. One scheduling implementation.** Extend `packages/db/src/calendar.ts`, `packages/db/src/schedule.ts`, `packages/db/src/free-slots.ts` and `packages/db/src/index.ts`. Use the same effective-time lookup in candidates, projected commitments, owner details, admission, reassignment, holiday reopening and regeneration. Start at the later of enrollment start and today, skipping elapsed starts, closed days and holidays. Within seven working days book at most max(0, total − ticked − future scheduled), counting a moved booking once. Preserve generated identities, exclusions and history. A clash in regeneration produces one marker and leaves capacity for later dates. Admission retains its atomic `SLOT_TAKEN` refusal.

Add `packages/db/src/session-changes.ts`. Offer 15-minute starts ending by local midnight. Adjacent intervals are legal. Test every affected interval against concrete and projected commitments with the copied duration. Exclude only the source of a move or the set being replaced. Lock, recheck, release affected intervals before rebooking and audit changes. On a cap reduction or promotion of an attention row at full capacity, release the latest surplus automatic booking first using M3's reversible window adjustment. Never displace an agreed move silently. Reject an impossible edit atomically. Refill after an absence, cancellation or undo. Preserve the original date on moves, record the previous start in `moved_from` and prevent cancelled or absent originals from reappearing.

**Step 3. Background processing.** Add `apps/worker/src/schedule.ts`, `apps/worker/src/push.ts` and tests. Register both with the heartbeat in `apps/worker/src/index.ts`, including bounded shutdown and redacted errors. Upsert one BullMQ scheduler (a recurring Redis-backed job) for `schedule.generate` at `0 19 * * *` UTC with a comment for 00:30 IST the following day. Page school IDs via `withPlatform` only in the scheduler. Page active enrollment IDs inside `withSchool`. Enqueue ID-only jobs outside transactions. Recheck assignment, active state, archive and plan under the school lock per job. Skip stale, read-only and missing targets. Use the M3 generator in regenerate mode with a null system actor. Give each job a stable ID per school, enrollment and IST run date. Keep the entire generator safe on replay even after Redis forgets a job.

Add `packages/integrations/src/push/fake.ts` and export `@ds/integrations/push`. The outbox is a table of pending effects written alongside business data. After a successful transaction publish only event IDs via `apps/api/src/plugins/after-commit.ts`. An enqueue failure leaves the committed event pending. Recover pending events on worker startup and on a bounded periodic scan by school, without implementing the M5 general sweeper. Claim safely, call the fake outside the transaction with a stable event ID, then persist one recorded outcome. Reclaim stale claims. Use three attempts with exponential backoff starting at 30 seconds. Retain exhausted jobs in the failed list for inspection, persist failed push state and record an owner alert for terminal schedule failures without recursive alerts. Exercise handlers directly and extend the single local Redis wiring test in `apps/worker/src/heartbeat.test.ts`.

**Step 4. Protected reads and regeneration.** Follow add-api-endpoint for this and the next two steps. Start with strict Zod contracts in `packages/shared/src/contract/trainer.ts` and `packages/shared/src/contract/class-actions.ts`, export through `packages/shared/src/contract/index.ts` and extend `packages/shared/src/contract/auth.ts` and `packages/shared/src/errors.ts`. Add `routes.ts`, `schema.ts`, `service.ts` and tests under `apps/api/src/modules/trainer/`, `apps/api/src/modules/class-actions/` and `apps/api/src/modules/owner/schedule/` as appropriate. Register in `apps/api/src/server.ts`. Declare roles per route, validate every input and serialize explicit response projections. Keep `req.withSchool`, live session checks and read-only guards. No school, actor or trainer selection from trainer input.

Match the trainer on both enrollment and class, including lookups by lesson, undo, slot search, cursors and replays. Exclude archived students. Restrict My students to active enrollments, retain today's finished classes and keep a just-completed checklist reachable for undo. Recheck ownership after reassignment. Return identical 404s for foreign and missing IDs. Owner reads cover their own school, including an ordered list of unresolved clashes. Owner regeneration validates the enrollment and runs immediately.

**Step 5. Lessons.** Add `apps/api/src/modules/ticks/{routes,schema,service,messages}.ts` and tests. Lock and validate the active enrollment, matching copied lesson and selected class today. Use the single eligible class automatically, require explicit selection if ambiguous and never convert an absent or cancelled class. Record `completed_at`, `completed_by` and nullable `session_id`. Mark a linked class completed. Persist the tick receipt and messages below. On the last tick complete the enrollment, snapshot and cancel all later pending classes with `course_completed`, keeping each previous state and ID. Bypass ordinary capacity trimming until those snapshots exist.

Undo under the same lock. Clear completion, active tick and session link. Restore a class to scheduled only when no other completed lesson uses it. On reversing completion reactivate the enrollment, restore its exact cancellations including unresolved markers and skip the course row. Always skip the undone lesson row with `undone`. Preserve unrelated cancellations. If another tick in the same window is undone first, also reverse any completion no longer justified. Guard against a newly closed day, occupied slot or deactivated trainer. Keep closed dates closed and refill, return clashing restorations to owner attention and block deactivation while a final tick remains undoable. Recompute capacity, audit and roll back all changes together on failure.

**Step 6. Class actions and push producers.** In the class action services implement Absent for today's scheduled class, and move, cancel and daily change for eligible classes. Only the owner can resolve attention markers by moving or cancelling them. Save `changed_by`, cancellation cause, reason and audit. Check the contacted acknowledgment for rescheduling and recheck the expected source time and state under lock on every edit. Never create WhatsApp messages for these actions or calendar edits. Record one fake event per affected trainer and operation when an owner changes a class, admits, reassigns or alters a calendar that affects bookings. Cover old and new assignees appropriately. No self-notification, no event for an unchanged save, replay or rollback. Use fee-free payloads and recheck recipient scope before recording.

**Step 7. Shared Expo app.** Before writing app code read `apps/app/AGENTS.md` again, confirm the installed major in `apps/app/package.json` and consult `https://docs.expo.dev/versions/v58.0.0/` and applicable pages from `https://docs.expo.dev/llms.txt`. Use `apps/app/src/api/client.ts`, `apps/app/src/api/hooks/{trainer,class-actions}.ts` and `apps/app/src/trainer/` with existing role guards and UI components. Use distinct trainer URLs to avoid collision with owner Students. Replace Today, retain account controls and add `apps/app/app/(trainer)/my-students.tsx`, `apps/app/app/(trainer)/checklist/[enrollmentId].tsx` and `apps/app/app/(trainer)/reschedule/[sessionId].tsx`. Extend `apps/app/app/(owner)/{home,schedule,students/[id]}.tsx`. Share the action forms and show an explicit owner override on the otherwise read-only checklist. Provide owner Regenerate on the enrollment and Move and Cancel on Home attention items. Use `Linking.openURL("tel:" + phone)` on Android and iOS. On web show the number as a clickable link. Require confirmation that the student was contacted, without collecting call logs.

Use React Hook Form with Zod, role and identity scoped TanStack Query keys and one UUID per intended submission. Disable pending and read-only actions. Refresh affected lists, checklist, availability and owner views after saves, on focus, reconnect and IST day change. Clear caches on identity change. Show loading, empty, error and “Offline — will retry” states. Retry safe reads three times with exponential backoff. Never queue offline writes. Count down from the server deadline using elapsed time and resync on resume. Keep the Undo bar accessible after the last tick. Update `apps/app/src/auth/screens.test.ts` and add trainer render tests.

**Step 8. Review and handoff.** Run the full walkthrough below. Update `README.md` and reconcile the architecture, decisions and this plan with observed results. Check every root Code Review Rule including new files, SQL, transaction scope, privacy and secret handling. Report exact commands, test counts, emulator and web evidence and anything unverified. Do not commit, push, open a PR or merge without fresh approval.

After each step run its focused checks, then `pnpm verify`. Fix failures and rerun before continuing. Update Progress with actual IST time and paths, Surprises, Decision Log and Outcomes. Append a dated note at the bottom for any change of direction.

## Concrete Steps

Run from the repository root on `m4-trainer-schedule`. Use the Node version in `.nvmrc` (26.14.0) and pnpm 9.15.9. Preserve the existing ignored `.env`. Before test migrations and verification require the three test URLs to point to local `driving_school_test`. Use fake WhatsApp and push, local storage and only test-owned Redis keys.

```sh
git status -sb
node -v
pnpm -v
docker compose ps
node --env-file=.env -e '
  for (const key of ["TEST_DATABASE_URL","TEST_DATABASE_ADMIN_URL","TEST_DATABASE_MIGRATE_URL"]) {
    const u = new URL(process.env[key])
    if (!["localhost","127.0.0.1"].includes(u.hostname) || u.port !== "54329" ||
        u.pathname !== "/driving_school_test") throw Error(key)
  }
  console.log("Test targets verified")
'
pnpm verify
```

Expect healthy Postgres and Redis and 129 passing tests at the baseline. If stopped use `docker compose up -d --wait --no-recreate postgres redis`. The following commands are for approved implementation only. Use a dedicated shell, free ports and a new pair of temporary containers. Stop on any error. Wait for the two readiness commands to return `1` and `PONG`. The guard checks container identity by port mapping before every run. Never run an unqualified reset.

```sh
m4_pg=$(docker run --rm -d -p 127.0.0.1:54339:5432 --tmpfs /var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
m4_redis=$(docker run --rm -d -p 127.0.0.1:63809:6379 redis:7-alpine)
m4_files=$(mktemp -d)
docker exec "$m4_pg" psql -U postgres -d driving_school -Atc 'SELECT 1'
docker exec "$m4_redis" redis-cli ping
source scripts/m4-disposable.sh
cat packages/db/prisma/migrations/*_m4_trainer_schedule/migration.sql
```

The reviewed migration is already included. On a fresh disposable pair, apply it and seed privately. The two guarded resets used for Step 1 proved the full migration sequence from an empty database. They need no repetition for a routine walkthrough.

```sh
m4_disposable db:migrate
pnpm db:generate
m4_disposable db:seed > "$m4_files/demo"
pnpm db:migrate -- --test
pnpm --filter @ds/db test test/rls.test.ts test/schema-guard.test.ts
pnpm verify
```

Use the following focused commands in order at the indicated steps. Expect each relevant suite to pass with the behavior below. Run `pnpm verify` after each step even if no code changed in another package. Expect lint, all six type checks and all six test tasks green.

```sh
# 2
pnpm --filter @ds/db test test/schedule.test.ts test/session-changes.test.ts
pnpm --filter @ds/api test src/modules/owner
pnpm verify
# 3, after the manifest edits
pnpm install
pnpm --filter @ds/worker test
pnpm --filter @ds/integrations test
pnpm verify
# 4, run the trainer test before and after route registration
pnpm --filter @ds/api test src/modules/trainer src/modules/owner/schedule
pnpm --filter @ds/shared test
pnpm verify
# 5
pnpm --filter @ds/api test src/modules/ticks
pnpm verify
# 6
pnpm --filter @ds/api test src/modules/class-actions src/modules/owner
pnpm --filter @ds/worker test
pnpm verify
# 7
pnpm --filter @ds/app test
pnpm build
pnpm verify
```

For step 8 use the disposable shell function above. Start from a freshly migrated and seeded scenario. Preserve credentials in a private directory. Use separate terminals for the persistent emulator process and Metro, and run open when both are ready. See [the emulator guide](../ANDROID.md) for a fresh setup.

```sh
umask 077
export CLOCK_OVERRIDE=2027-01-04T06:55:00+05:30
m4_disposable --filter @ds/db exec tsx seed/m4.ts 25 > "$m4_files/fixture"
m4_disposable --filter @ds/api dev &
m4_disposable --filter @ds/worker dev &
jobs -l
# Separate terminals
scripts/android-emulator.sh run
scripts/android-emulator.sh metro
scripts/android-emulator.sh open
```

Expect the app at http://localhost:8084 and API health at http://localhost:4104/health. After the walkthrough run `pnpm build`, `pnpm verify`, `git diff --check`, `git diff` and `git status --short`. Expect a successful web export, no failed tasks and no whitespace warnings. Review untracked files separately.

## Validation and Acceptance

Use Vitest, `buildApp().inject()`, real Postgres with `app_user` and isolated fixtures from `@ds/db/test`. Set `setTestNow("2027-01-04T06:55:00+05:30")` and restore `setTestNow(null)` after each case. No external network or real contact details. Add the following named tests.

| Test | Evidence required |
| --- | --- |
| `returns only Suresh's Today cards` | Before route registration a valid authenticated GET returns 404. Afterwards expect 200 with Ravi at 07:00 IST, no other trainer's or school's classes and no financial keys anywhere in the raw JSON. |
| `isolates M4 data and actions` | For each table verify forced policies, composite references, A cannot read or write B and no rows without scope. For every endpoint test success, malformed or injected scope 400, missing auth 401, wrong role 403, hidden ID 404, old app 426 and a business failure. Include foreign cursors, replays, reassignment, suspended and expired writes (403 `SCHOOL_READ_ONLY`), unchanged history and recursive financial-field checks. |
| `rolls seven working days once` | Compare nightly, concurrent and on-demand runs. Check the UTC/IST rollover, future start, elapsed starts, holiday add/remove, changed weekdays, moved original, cap, inactive schools, one clash, later free dates and unchanged results and audits on retry. Verify one scheduler registration and ID-only work. |
| `changes only eligible intervals` | Cover effective dates beyond the window, two changes, preserved moves, copied length, adjacent slots, midnight, a stale two-client save returning 409, cancellation causes, a full-cap marker and owner resolution. Absence keeps counts, refills capacity and creates no message. Check audit and rollback. |
| `ticks once and undoes the exact tick` | Cover out-of-order, extra, ambiguous and confirmed second lessons, double requests, stale undo after re-tick, other author's undo, 59.999 s success and 60 s refusal. A shared class stays completed until its final linked tick is undone. |
| `reverses a three-lesson completion` | Check completion cancellation IDs, both 60-second deadlines, exact restoration, repeated undo, unrelated cancellations, concurrent holiday or conflict, earlier-tick undo and rollback on audit failure. Verify valid payments alone affect the server-only fee text. |
| `records gated messages and fake pushes once` | Test all gate failures, connected success, queue delay metadata, skipped undo, zero delivery, post-commit visibility, rollback, duplicate jobs, recipient changes, enqueue failure, recovery and exhausted retries. |
| `renders Today and Checklist with a timed Undo` | Verify two taps or fewer, dated ticks, next lesson, second confirmation, deadline on resume, dialler link, call acknowledgment, exact warning, role guards, offline and read-only state, paging, invalidation and no money in trainer views. |

**Web and DrivingSchoolTest.** Run these checks on both clients, resetting only the disposable scenario between independent runs. In the dedicated shell run `m4_disposable --filter @ds/db exec tsx seed/m4.ts inspect` to print only status, counts, deadlines and fake push outcomes for the fixture. Implement this read-only mode alongside the seed in step 1 and finish the fake-event query in step 3. Use a separate browser profile for `owner1@example.test` with the seed password printed locally. Sign in as Suresh with synthetic phone `99999 80002` and the temporary password from the M4 fixture. Replace it on first login. Use a separate school-two owner session to check isolation. Never save credentials or real numbers in evidence.

**Today, tick, undo, re-tick.** The 25-lesson fixture gives Ravi (`99999 80003`) 30-minute classes at 7:00 AM on 04–09 and 11 Jan 2027. Verify chronological cards with time, name, count, progress bar, Call, Tick lesson and Absent. Tap Ravi and see numbered lessons with the next one highlighted. Tick lesson 1. See the date 04 Jan 2027, grey finished class with a text status, and Undo. Undo within 60 seconds and confirm the checkbox clears and class returns. Tick again. Check active My students sorted by effective time. From web Network inspect the raw Today response, checklist and mutation responses recursively for the absence of fees, balances and payments. Verify blocked owner deep links and no other trainer's students.

**Tomorrow and absence.** Stop just the two foregrounded development jobs using `fg %N` with their numbers from `jobs -l` and Ctrl-C. Set `export CLOCK_OVERRIDE=2027-01-05T06:55:00+05:30` and relaunch the same API and worker commands without reseeding. Sign in again if required. Ravi returns at 7:00 AM. Tap Absent and reload. Expect “Lesson 1 of 25”, no second tick or message, and the next lesson still highlighted.

**Call and change.** From the checklist open tomorrow's 06 Jan booking. Tap Call and see the dialler on Android or a visible number with a `tel:` link on web. Dismiss without placing a call, then simulate contact in the fixture. Choose Move this class and 5:00 PM. Before saving require “No message will be sent. Make sure you've told the student.” Refresh the owner's day and week views. Verify 5:00–5:30 PM, no 7:00 AM duplicate and no WhatsApp row. Cancel 07 Jan with a reason. Set the daily time to 8:00 AM starting 09 Jan and verify 08 Jan stays at 7:00 AM. Use owner Regenerate twice and verify no duplicate bookings. Check that an owner override tick and undo restore the original count. Move a class as owner and verify a single fake event for that move. Use the fixture's separate conflicting pair to see a Home attention item, move it to a free slot and verify it disappears. Repeat with Cancel in a fresh run.

**Three-lesson finish.** Stop the disposable API and worker. Use the fresh pair procedure in [the Android guide](../ANDROID.md) with `CLOCK_OVERRIDE=2027-01-04T06:55:00+05:30` and `m4_disposable --filter @ds/db exec tsx seed/m4.ts 3 > "$m4_files/fixture"`. Relaunch both jobs. Tick 1 on Monday. Advance to Tuesday as above. Tick 2, decline the second-lesson prompt once, then confirm 3 in Tuesday's class. Verify completion and Wednesday's cancellation. Undo 3 within 60 seconds. Expect active status, two dated ticks, Tuesday still completed, Wednesday scheduled again, both final messages skipped and Ravi back in My students. Also test an ordinary one-tick-per-day finish where undo restores the third class itself.

Check buttons at least 48 px high, body text at least 16 px, WCAG AA contrast, text labels alongside colour, short English dates and 12-hour IST times. Record actual device, browser and test results. Leave unobserved checks open.

## Idempotence and Recovery

The school lock serializes edits. The generated-date index, per-request audit lookup and stable push keys make concurrent retries safe. Bind each request UUID to school, operation, authenticated actor and validated intent. Reject conflicting reuse, reauthorize on replay, return the original successful identifiers and refetch current state. Replaying an undone tick must never tick again. A new intentional tick needs a new request UUID. Duplicate undo by the author is a no-op. Leave unrelated cancellations, payments and receipt files untouched.

Roll back a failed transaction completely. Retry a failed school job using its IDs after resolving the cause. Check event state before replaying failed work. Stop worker consumers before a code rollback. For an unapplied migration correct the draft and retest from scratch on the disposable instance. Once applied keep history intact, preserve the additive schema, revert callers and use a reviewed forward repair. Never reset the normal development database, remove its volume, flush shared Redis or rewrite main.

Sign out on the emulator and web. Stop the emulator using `scripts/android-emulator.sh stop` and stop only the jobs and Metro started here. Run `docker stop "$m4_pg" "$m4_redis"` for the verified temporary containers, remove only this run's temporary files and `unset CLOCK_OVERRIDE`. Leave normal Compose services healthy.

## Artifacts and Notes

Final run after ADR-026 on 2026-12-22, Node 26.14.0 and pnpm 9.15.9.

```text
pnpm build    6/6 including web export
pnpm verify   Biome 223 files, typecheck 6/6, test 6/6 uncached
Tests         db 67, api 54, app 26, shared 15, worker 12, integrations 1
Total         175 passed
Android       API 35 ARM64, 1080 × 2400 at 400 dpi, Expo Go 58.0.7
Cold boots    11.275 s and 9.998 s
```

Observed planning baseline on `10e6cff`, Node 26.14.0 and pnpm 9.15.9.

```text
Checked 182 files in 41ms. No fixes applied.
Type checks    6 successful, 6 total
Tests          db 57, api 38, app 16, shared 15, worker 2, integrations 1
Total          129 passed
```

The scheduler wiring test registered the same job twice alongside the heartbeat. Redis held exactly two schedulers. The nightly pattern is `0 19 * * *` UTC. An abbreviated Today result for the 25-lesson run follows.

```json
{"day":"2027-01-04","items":[{"name":"Ravi","done":0,"total":25,"startsAt":"2027-01-04T01:30:00.000Z","status":"scheduled"}]}
```

The 25-lesson web run ended with one completed lesson and one absence. The 06 Jan move produced a single 11:30 UTC start. A 07 Jan cancellation recorded trainer_unavailable. An owner resolution and an owner move produced two recorded fake events. The three message rows were skipped, two undone and one disconnected. Both short-course runs finished active with two completed classes, Wednesday scheduled, and both final rows skipped as undone. Example for a tick at 06:55 IST on 04 Jan 2027 is `completedAt=2027-01-04T01:25:00.000Z` and `sendAfter=2027-01-04T01:26:00.000Z`.

## Interfaces and Dependencies

**Database.** Map Prisma names to snake case. Both tables have `id uuid PRIMARY KEY` generated by UUID default, `school_id uuid NOT NULL` referencing schools, `created_at timestamptz(6) DEFAULT now()` and unique `(school_id,id)`. Index every foreign key and use `(school_id,parent_id)` to reference `(school_id,id)`. Enable and force RLS on each. Grant SELECT, INSERT, UPDATE, DELETE to `app_user` and `app_admin`. Set `tenant_isolation` for `app_user` with both USING and WITH CHECK equal to `school_id = nullif(current_setting('app.school_id', true), '')::uuid`. Set `platform_access` for `app_admin` with both predicates true.

| Model | Additional storage |
| --- | --- |
| `EnrollmentSlotChange` → `enrollment_slot_changes` | `enrollment_id uuid` with enrollment cascade, `effective_on date`, `slot_start time(0)` on a quarter-hour, `changed_by uuid` referencing users. Required fields, unique (school_id, enrollment_id, effective_on). |
| `PushEvent` → `push_events` | `recipient_id uuid` referencing users, `source_id uuid` referencing an audit row, `kind text` (new_student, schedule_changed, schedule_failed), `status text` (pending, processing, recorded, failed, skipped), `claimed_at` and `recorded_at` nullable timestamptz(6). Check allowed values, unique (school_id, source_id, recipient_id, kind), index (school_id, status, created_at). |
| `EnrollmentLesson` | Nullable `active_tick_id uuid` with scoped, unique reference to `audit_log`. Existing rows remain valid. A `lesson_tick` audit row uses its ID as tickId and entity_id as clientRequestId. Keep lesson, enrollment, optional session, completion transition and affected session IDs and prior states in validated audit snapshots. Use the existing (school_id, entity, entity_id) index for request replay. |

**Internal interfaces.** Preserve M3 entry points. These are target TypeScript signatures. `Tx` and `GenerationResult` come from `@ds/db`. The fake driver records by event ID for deduplication.

```ts
type ScheduleJob = { schoolId: string, enrollmentId: string }
type PushJob = { schoolId: string, eventId: string }
type SlotChange = { effectiveOn: Date, slotStart: Date }
type Slots = { dates: string[], slotStarts: string[], effectiveSlot?: string }
type ActionContext = { actorId: string, at: Date }
function generateSessions(tx: Tx, enrollmentId: string, mode: "admission" | "regenerate", actorId: string | null, at: Date): Promise<GenerationResult>
function reconcileCalendar(tx: Tx, actorId: string, at: Date): Promise<string[]>
function effectiveSlot(base: Date, changes: readonly SlotChange[], day: string): string
function rescheduleSlots(tx: Tx, source: string | ClassSession, query: SlotSearch, at: Date): Promise<Slots>
function changeSession(tx: Tx, sessionId: string, input: Change, who: ActionContext): Promise<boolean>
function registerSchedule(queue: Queue): Promise<void>
function scheduleNightly(queue: Sink): Promise<void>
function generateForEnrollment(job: ScheduleJob): Promise<GenerationResult | undefined>
function afterCommit<T>(work: () => Promise<{ result: T, events: PushJob[] }>, publish: (job: PushJob) => Promise<void>): Promise<T>
function recordPush(job: PushJob): Promise<void>
interface PushDriver { send(event: { eventId: string, recipientId: string, kind: "new_student" | "schedule_changed" | "schedule_failed" }): Promise<void> }
```

**HTTP and shared contract.** All IDs are UUIDs, dates `YYYY-MM-DD`, times `HH:mm` IST and instants ISO UTC. Define strict schemas and infer these types in `@ds/shared/contract`. The permission map adds `trainerSchedule: ["trainer"]` and `classActions: ["trainer","owner"]`. Owner actions use `manageSetup`. Bind the exact role to each URL prefix. Each service below takes `(tx: Tx, input: I, session: SessionIdentity, clock: () => Date) => Promise<O>` where I combines the path, query and body specified in its row and O is the response. Expose matching hooks in the app.

```ts
type PageQuery = { cursor?: string, limit?: number } // default 25, max 100
type Page<T> = { items: T[], nextCursor: string | null }
type StudentProgress = { enrollmentId: string, studentId: string, name: string, phone: string, slotStart: string, done: number, total: number }
type ClassCard = StudentProgress & { sessionId: string, startsAt: string, endsAt: string, status: "scheduled" | "completed" | "absent" }
type Today = Page<ClassCard> & { day: string, serverNow: string, readOnly: boolean }
type UndoRef = { tickId: string, undoUntil: string }
type Lesson = { id: string, seq: number, title: string, completedAt: string | null, undo: UndoRef | null }
type Checklist = StudentProgress & { status: "active" | "completed", serverNow: string, readOnly: boolean, lessons: Lesson[], sessions: ClassCard[] }
type Tick = { clientRequestId: string, enrollmentId: string, lessonId: string, sessionId?: string, confirmSecond: boolean }
type TickResult = UndoRef & { enrollmentId: string, lessonId: string, serverNow: string, completedAt: string, courseCompleted: boolean }
type SlotSearch = { mode: "move" | "daily", date: string }
type Source = { clientRequestId: string, expectedStartsAt: string }
type Change = Source & { contacted: true } & (
  | { action: "move", date: string, slotStart: string }
  | { action: "cancel", cause: "trainer_unavailable" | "manual", reason: string }
  | { action: "daily", effectiveOn: string, slotStart: string, expectedSlot: string }
)
type ActionResult = { enrollmentId: string, sessionId: string }
type Attention = Omit<ClassCard,"status"> & { trainerId: string, trainerName: string, status: "needs_attention" }
```

Use `/v1` before each path. `{role}` expands to separate literal trainer and owner routes. GET requests have no body. All successes use 200 except the initial 201 tick. The existing owner schedule response stays compatible.

| Method and path | Service and input beyond path params | Response |
| --- | --- | --- |
| GET `/trainer/today` | `readToday`, PageQuery | Today |
| GET `/trainer/students` | `myStudents`, PageQuery | `Page<StudentProgress>` |
| GET `/{role}/enrollments/:id/checklist` | `readChecklist`, none | Checklist with today's and upcoming classes |
| POST `/{role}/ticks` | `tickLesson`, Tick | TickResult, replay 200 |
| DELETE `/{role}/ticks/:id` | `undoTick`, server tick ID | `{ enrollmentId: string, lessonId: string }` |
| POST `/trainer/sessions/:id/absent` | `markAbsent`, Source | ActionResult |
| GET `/{role}/sessions/:id/free-slots` | `availableChanges`, SlotSearch | Slots |
| POST `/{role}/sessions/:id/reschedule` | `reschedule`, Change | ActionResult |
| GET `/owner/schedule/needs-attention` | `listAttention`, PageQuery | `Page<Attention>` |
| POST `/owner/enrollments/:id/regenerate` | `regenerate`, empty object | GenerationResult with scheduled and needsAttention counts |

Return the existing `{error:{code,message,details}}` envelope. Keep `INVALID_INPUT`, `NOT_FOUND`, `SCHOOL_READ_ONLY` and `SLOT_TAKEN`. Register 409 codes `SECOND_LESSON_CONFIRMATION_REQUIRED`, `SESSION_SELECTION_REQUIRED`, `SESSION_CHANGED`, `LESSON_ALREADY_TICKED`, `UNDO_EXPIRED` and `REQUEST_CONFLICT`. A stale response must trigger a refresh without resubmitting a changed intent.

**Message rows.** In the tick transaction set direction `out`, kind `template`, `related_type=m4_tick`, `related_id=tickId` and `send_after=completedAt+60s` on each row. Use distinct keys `lesson:<tickId>` and `course_completed:<tickId>`. Store `lesson_completed` parameters `{student,done,total,lesson_title,remaining}` and final `course_completed` parameters `{student,total,fee_status}`. Compute outstanding integer paise from copied fee less discount and summed valid payments. Use `formatINR` only for display in the server-side template. Never return those parameters to trainers. Require opt-in, no opt-out, guardian name, phone and recorded consent for a student under 18 on the IST admission date, a connected account and a writable school. Store `skipped` with the specific gate reason, including `whatsapp_not_connected` for an unconnected account. Otherwise use `queued`. Undo sets `skip_reason=undone` even on a previously skipped row. No WhatsApp job in M4. Exclude pre-delivery `m4_tick` rows when dispatch is introduced. Later delivery must recheck eligibility, state and time.

**Dependencies.** In `apps/worker/package.json` add `@ds/db`, `@ds/shared` and `@ds/integrations` via `workspace:*`. In `apps/api/package.json` reuse approved `bullmq@^6.7.13` for post-commit jobs. Update `packages/integrations/package.json` and `pnpm-lock.yaml`. Keep existing ioredis, Zod, Expo and test tools. In `turbo.json` pass `DATABASE_ADMIN_URL` to worker development for school enumeration, `PUSH_DRIVER` to API and worker development and serialize `@ds/worker#test` after `@ds/api#test` with the existing test environment. Set the worker Vitest script to `--no-file-parallelism` for shared test tables. No new environment variables, external services, native modules or unapproved dependencies.


2026-12-22 revision. The owner requested a permanent Android emulator workflow during Step 8. It replaces the Moto walkthrough. Review also tightened the daily precondition and retained-job recovery under ADR-025.

2026-12-22 closeout. Added the resumed owner walkthrough, cold restart, trace and final verification results. Reproduction uses the existing migration and private fixture output. The subsequent owner instruction authorizes a branch commit and push.

2026-12-22 follow-up. The owner requested investigation and publication of the branch. ADR-026 resolves the deprecation with driver pipelining, covered by a failing-then-passing regression and the full suite.
