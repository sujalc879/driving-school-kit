# M8: Send real pushes, end subscriptions cleanly and give the admin a panel

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

After M8:

- **A trainer's phone gets a push** when the owner moves, cancels or re-times one of their classes, changes a holiday or the working days, or gives them a new student.
- **An owner's phone gets a push** when a WhatsApp message fails or the WhatsApp connection needs action. The older alerts (receipt PDF, report and nightly schedule failures) become real pushes too.
- **An expired school is marked expired every night.** The owner sees on every screen why the school is read-only, can still look at and export everything, and can't save.
- **The company admin has a panel.** They can open a school and see how much it is used, its WhatsApp health and its template status. They can read the message log and the failed jobs of all schools and search the audit log. They can also open a school's own screens to help its owner, without being able to change anything. This is the *support view*. The architecture calls it read-only impersonation.

Everything can be checked in a browser with simulated drivers, except a real push. A real push needs an installed build of the app on a real phone. The product owner does that later on their Mac.

## Progress

- [x] (2026-12-26 19:50 IST) Read `AGENTS.md` and the package instructions, the M8 section of the build guide, `docs/PLANS.md`, the architecture, the decisions and the M7 outcomes. Created and pushed `m8-push-subscriptions-admin` from `main` at `c5eba85`.
- [x] (2026-12-26 19:50 IST) Baseline `pnpm verify` passes with 420 tests: 29 shared, 25 integrations, 59 app, 84 DB, 102 API and 121 worker. The first run failed only because this container has another browser build (see Surprises).
- [x] (2026-12-26 19:53 IST) Checked the support view and the phone handover outside the repository (see Artifacts). Wrote this plan. No code changed.
- [x] (2026-12-26 20:09 IST) The product owner approved this plan with the recommended answers to all four open decisions.
- [x] (2026-12-26 20:14 IST) Step 1, database part. Added migration `20261226144226_m8_push_admin`, the `readOnly` option of `withSchool`, `releaseDeviceToken` in `packages/db/src/devices.ts` and `packages/db/test/push.test.ts`. Removed an unrelated `working_days` default that Prisma generated. All 87 DB tests and the DB type check pass.
- [x] (2026-12-27 01:01 IST) Step 1, rest. The full verify passes with 423 tests.
- [x] (2026-12-27 01:01 IST) Step 2. Split `packages/integrations/src/push/` into types, the fake and the Expo driver, and installed `expo-server-sdk` 8.1.0. Moved push out of `apps/worker/src/schedule.ts` into `apps/worker/src/push/{content,deliver,receipts,recover,queue}.ts` with its own queue. `templateLabel` moved to `@ds/shared`, so the worker and the app use the same names. Lint, type checks and 441 tests pass: 29 shared, 30 integrations, 59 app, 87 DB, 102 API and 134 worker. 16 of 16 deliberate faults fail a named test. One first went unnoticed because a database check also stops it, which led to a stronger test.
- [x] (2026-12-27 01:09 IST) Step 3. Added `apps/api/src/modules/devices/`, `apps/app/src/push/`, the card on Home and Today, the switch in Settings and on Today, `apps/app/app.config.ts` and ADR-030. Installed `expo-notifications` 58.1.12 with the version list that ships with SDK 58, because Expo's version server can't be reached from the cloud container. The web and Android bundles build, and the web one contains no push code. 14 of 14 deliberate faults fail a named test. One first went unnoticed and led to a stronger test.
- [x] (2026-12-27 01:13 IST) Step 4. Added `apps/worker/src/subscriptions.ts` (00:45 IST), `GET /v1/owner/access` and `apps/app/src/owner/access-banner.tsx`, which the owner layout shows at the top of every page. Trainers get their own plain notice. The worker now restores both nightly schedules if Redis loses them. 11 of 11 deliberate faults fail a named test.
- [x] (2026-12-27 01:18 IST) Step 5. Added `packages/shared/src/contract/admin.ts` and `apps/api/src/modules/admin/{messages,jobs,templates,audit}/`, school detail and the WhatsApp status in the school list. The only change in an M7 file exports its status rule as `messageStatus`. 14 of 15 deliberate faults fail a named test. The other one, an owner with the admin permission, is still stopped by the separate admin sign-in check.
- [x] (2026-12-27 01:24 IST) Step 6. Added `apps/api/src/plugins/support-view.ts`, `apps/api/src/modules/admin/support/` and ADR-031. `paymentHistory` reads a snapshot instead of locking the enrollment. The tests take their routes from the running app: all 25 owner reads give the admin the owner's answer, every write is refused and no row changes. 15 of 15 deliberate faults fail a test. One needed a real race between six requests before a test could see it.
- [x] (2026-12-27 01:33 IST) Step 7. Added the five admin pages, `apps/app/src/admin/` and the support view in `apps/app/src/auth/session.ts`. Courses, trainers, holidays and the logo now switch their save buttons off in a read-only school too. 20 of 20 deliberate faults fail a test.
- [x] (2026-12-27 01:47 IST) Step 8, walkthrough and documents. All six browser checks pass on two fresh disposable pairs (see Artifacts). They showed five more buttons that stayed active in a read-only school: **Edit details**, **Reassign trainer**, **Delete student** and **+ Add student** on two pages. They are off now. Generated the Android project from `app.config.ts` with made-up IDs to check the steps in `docs/ANDROID.md`. Reviewed the whole change against every Code Review Rule. Nothing breaks one.
- [x] (2026-12-27 01:51 IST) Step 8, last part. `pnpm verify` passes with 487 tests and nothing cached: 29 shared, 30 integrations, 78 app, 87 DB, 126 API and 137 worker. `pnpm build` passes. Opened [pull request 12](https://github.com/sujalc879/driving-school-kit/pull/12) into `main`. It is not merged.
- [ ] Mac only: the DrivingSchoolTest emulator check.
- [ ] Mac only: a real push to the product owner's phone.

## Surprises & Discoveries

- **Half of the push work exists.** M4 to M7 already write a `push_events` row in the same transaction as each change, decide who may receive it, and recover lost jobs. Only the text, the phones and the real driver are missing. `FakePush` remembers events in memory.
- **Neither Expo Go nor the DrivingSchoolTest emulator can receive a push.** Expo's SDK 58 page says that Expo Go on Android has had no remote notifications since SDK 53. `docs/ANDROID.md` says that the emulator image has no Google Play services. In Expo Go on Android, importing `expo-notifications` prints warnings and asking for a token throws an error. The app must therefore load the package only outside Expo Go.
- **The Expo server package has no time limit and its errors can contain a phone's push token.** `expo-server-sdk` 8.1.0 calls `fetch` without a timeout. Expo's own example of a `DeviceNotRegistered` error quotes the token. We need our own limit and must never log or store Expo's message text.
- **A token is unique across all schools, but one school can't see another's row.** If a phone moves from school A to school B without a clean sign-out, B's insert fails on a row that B can't see. That needs one narrow database function.
- **One owner read takes a row lock.** `paymentHistory` in `apps/api/src/modules/owner/payments/queries.ts` uses `SELECT … FOR SHARE`. PostgreSQL refuses that in a read-only transaction, so this page would fail in the support view.
- **Pushes share a queue that runs one job at a time.** The nightly schedule uses the same `classroom` queue. A slow answer from Expo would hold up the schedule, and the schedule would hold up pushes.
- **Installed apps reject unknown fields.** Response contracts are strict objects. New data for owners needs a new endpoint, not a new field on an old one.
- **A tap on a push can arrive before the person's screens exist.** Sign-in replaces the first screen, so an early step would be lost. The app waits until the owner or trainer screens are open and then goes to the right one.
- **Two support view bugs showed up while writing the screen tests.** Support answers always say `readOnly: true`, so the banner told a healthy school that its plan had ended. It now follows the reason. The lesson and class-change pages chose their address from the signed-in role, which is `admin` there, and would have crashed. `screenRole` in `apps/app/src/auth/routing.ts` now answers for the guards and for them.
- **Opening a BullMQ queue writes to Redis.** It saves a small `meta` key. The admin reader uses `skipMetasUpdate`, so looking at failed jobs changes nothing.
- **The first baseline run failed in this container.** Three PDF tests looked for a browser build that is not installed here. A link outside the repository to the installed build fixed it. Nothing in the repository was wrong.

## Decision Log

- **Decision: a push says who and when, never money.** Trainer texts use the student's name, class date and time, as Flow A shows ("New student: Ravi, daily 7:00 AM from 8 Dec"). No push has a phone number, a cancel reason, a fee or a balance. The code that builds a trainer's text does not read money columns. Rationale: AGENTS.md rule 8 and Architecture "Push". Approved by the product owner, who knows that names pass through Expo, Google and Apple. Date: 2026-12-26.
- **Decision: one phone belongs to one signed-in user.** The token is tied to the login session. Signing out, a password change or a deactivation removes it, as today. If the same phone signs in elsewhere, the new sign-in takes the token over. Pushes go only to sessions that are still valid. Rationale: a phone must never show another school's news. Date: 2026-12-26.
- **Decision: a push is sent at least once.** If the worker stops after Expo accepted a push, it sends it again with the same tag, and the phone replaces the first one. Rationale: a repeated notice is harmless and a lost one is not. This differs from WhatsApp, where a repeat costs money and annoys a student. Date: 2026-12-26.
- **Decision: pushes get their own queue.** `push.send` moves from `classroom` to `push`, with five jobs at a time. Date: 2026-12-26.
- **Decision: keep Expo's ticket numbers on the event row.** Expo reports dead phones and wrong credentials about 15 minutes later. A job every 15 minutes reads the reports for the saved tickets and then erases the tickets. A new table is not needed. Date: 2026-12-26.
- **Decision: the support view is a set of admin routes, not an owner login.** For every owner route that reads, the API adds the same route under `/v1/admin/support/:viewId/owner/…`. The admin uses their own signed-in session with its authenticator check. No owner token is ever created. Routes that write are not copied, so there is nothing to call. Rationale: read-only by construction, and `withPlatform()` stays inside `/v1/admin/*` as rule 1 demands. Date: 2026-12-26.
- **Decision: the database refuses writes as well.** Every support view request runs in a `READ ONLY` transaction. A future read route that writes by mistake fails instead of changing a school. Date: 2026-12-26.
- **Decision: the audit entry is the permission.** Starting a support view writes an audit entry with the admin, the school, the reason and the time. Each request looks that entry up. No entry means no access. It ends after 30 minutes, when the admin leaves or when their session ends. Rationale: a view can't exist without a record, and no extra table is needed. Lesson ticks already use audit rows this way (ADR-024). Approved by the product owner. Date: 2026-12-26.
- **Decision: a page about one school runs in `withSchool`, even for an admin.** Row security then limits every query to that school. Only lists across schools use `withPlatform`, and those select named columns. Rationale: existing helpers such as `whatsappState` have no school filter of their own. Date: 2026-12-26.
- **Decision: the cross-school message log hides the student.** It shows the school, time, message type, status, reason and attempt. It has no name, phone, text or amount. Support opens the school when it needs more. Rationale: collect and show only what is needed (DPDP). Date: 2026-12-26.
- **Decision: failed jobs are view-only.** The list shows the job type, school, record ID, tries and time, read from Redis. There is no retry button. Rationale: the record behind a job already says `failed`, so running the job again would do nothing, and a WhatsApp send must never be repeated blindly (ADR-029). Approved by the product owner. Date: 2026-12-26.
- **Decision: the expiry job only records what is already true.** Writes are blocked at the cutoff by the check on every request. The job changes `trial` or `active` to `expired`, writes an audit entry and leaves suspended schools alone. A late or repeated run is harmless. Date: 2026-12-26.
- **Decision: template wording stays in code.** Admin shows the five definitions and their status in every school. Changing the wording needs a new version and Meta's approval (Architecture "WhatsApp design"). Date: 2026-12-26.
- **Decision: M8 does not change how WhatsApp connects or sends.** M8 reuses two read helpers from `apps/api/src/modules/owner/whatsapp/`. It moves and renames no M7 file, because fixes from `m7-meta-test` may land in them. Date: 2026-12-26.
- **Decision: a small `app.config.ts` now, the rest in M10.** It reads the Expo project ID, app IDs and the Firebase file path from the environment. Without them the app works as before and says that this build can't receive notifications. No `eas.json` and no `expo-dev-client`: a local debug build is enough for the phone test, and `expo-dev-client` would change how the Mac opens Expo Go. Date: 2026-12-26.
- **Decision: owner alerts go out at any hour.** Phones have their own night mode. Date: 2026-12-26.

- **Decision: the banner of an expired school says "Contact us to renew".** An optional `EXPO_PUBLIC_SUPPORT_CONTACT` adds a contact. It stays blank in the public repository. Approved by the product owner. Date: 2026-12-26.
- **Decision: contracts and error codes are added in the step that first uses them**, not all in Step 1. Rationale: each step stays small and nothing is unused. Date: 2026-12-26.
- **Still open, only before the phone test:** the Android app ID, for example `in.example.drivingschool`. It can't change after the first Play Store upload.

## Outcomes & Retrospective

All eight local steps are built. The worker sends pushes from an outbox, ended plans expire every night, owners read why their school is read-only, and the admin has a panel with a read-only support view.

What the evidence covers:

- **Simulated.** Tests and the browser walkthrough use the fake WhatsApp and push drivers and local files. Moving a class recorded one push for the trainer's one registered phone and none for the other school.
- **Stubbed HTTP.** The Expo driver's requests are checked against the shapes in Expo's documentation. Expo has not received any of them.
- **Generated, not built.** The Android project from `app.config.ts` has the app ID, the Firebase file, the channel and the color. No app was built from it.
- **Not done.** The DrivingSchoolTest walkthrough and a push to a real phone. Both need the Mac. `docs/ANDROID.md` has the steps. `PUSH_DRIVER` stays `fake` until the phone test is recorded and ticked in Progress.

Check these first in the phone test, because nothing here could prove them:

- an installed debug build gets a token with the Expo project ID and Firebase file;
- a tap opens the right screen when the app was closed;
- a repeated push with the same tag replaces the first one;
- Expo reports the phone as gone after the app is removed, and the row disappears.

iOS is not covered at all. It needs the Apple developer account and comes with M10.

What we learned: deliberate faults found five gaps in tests that looked complete. Screen tests found two bugs in the support view that no API test could see. The browser found buttons that nobody had listed.

Left for later: M9 adds the cross-tenant test from the route list, which can reuse the list in `support.test.ts`. M10 adds the store settings and `eas.json`. The generated Android project asks for the microphone permission, which is a default of `expo-image-picker`. Turn it off before the store release.

## Context and Orientation

**The product.** Many driving schools share one system. Owners and trainers use one Expo app on Android, iOS and web. Admins (our company) use the web only. Students have no app and get WhatsApp messages.

**Rules that shape M8** (AGENTS.md and Architecture):

- *Tenant isolation.* Every tenant table has a `school_id` and forced Postgres row-level security (RLS), which hides the rows of other schools. `withSchool(schoolId, fn)` in `packages/db/src/client.ts` opens a transaction for one school as the `app_user` role. `withPlatform(fn)` uses the `app_admin` role, sees all schools, and is allowed only in `/v1/admin/*` routes and in jobs that list schools.
- *Outbox.* A side effect is first saved as a row in the same transaction as the change. The job is added after the commit, and a scan every minute adds any job that was lost. Nothing calls Expo, Meta, S3 or the PDF browser inside a request transaction.
- *Trainers never see money*, and only their own students.
- *Read-only.* Flow J: a school whose plan ended or is suspended can sign in, read and export, but not write. `isSchoolReadOnly` in `packages/shared/src/schools.ts` decides, and `apps/api/src/plugins/school-context.ts` applies it to every request that isn't a GET.
- *Audit.* Changes to school records write `audit_log` in the same transaction.

**What exists for pushes.** `device_tokens` stores a phone's Expo token, tied to a login session. No route fills it yet. `apps/api/src/modules/auth/session.ts`, `password.ts` and `owner/trainers/service.ts` already delete tokens on sign-out, password change and deactivation. `push_events` is the outbox: one row per audit entry, recipient and kind. `enqueuePush` in `apps/api/src/plugins/after-commit.ts` writes trainer events. The worker writes owner alerts in `apps/worker/src/{schedule,receipts/jobs,reports/jobs,whatsapp/records}.ts`. `apps/worker/src/push.ts` claims an event, checks the recipient again and calls the driver. `recoverPushes` in `apps/worker/src/schedule.ts` is the minute scan.

**What exists for admins.** `apps/api/src/modules/admin/auth` handles sign-in with an authenticator code. `apps/api/src/modules/admin/schools` lists, creates and updates schools. The app has one admin screen, `apps/app/app/(admin)/schools.tsx`. `whatsappState` (`owner/whatsapp/state.ts`) and the message status rules (`owner/whatsapp/history.ts`) can be reused for reading. The five templates are in `packages/integrations/src/whatsapp/templates.ts`. BullMQ (the Redis job queue) keeps jobs that failed three times in the `receipts`, `reports`, `whatsapp` and `classroom` queues. They hold IDs only.

**What exists in the app.** `apps/app/src/auth/session.ts` holds the session in memory, refreshes it and sends every request. `src/auth/routing.ts` and `guards.tsx` decide which role sees which screens. "This school is read-only" appears as a plain line on some screens, without a reason.

**Other branch.** `m7-meta-test` holds the product owner's live WhatsApp test. It touches only the M7 plan, the M7 part of the build guide, one comment in `.env.example` and a new seed file. M8 stays out of those.

## Plan of Work

Each step leaves the repository working, ends with `pnpm verify`, updates this file, and is committed and pushed to `m8-push-subscriptions-admin`.

**Step 1. Database, contracts and the read-only transaction.** Add migration `m8_push_admin`. `push_events` gets `reason` (why it was skipped or failed) and `tickets` (Expo's ticket numbers until they are checked), with a check that only a recorded event has tickets. Add the function `device_token_release(text)`. It deletes the row with exactly that token in any school and returns nothing, so the caller learns nothing. It follows ADR-020: owned by `app_owner`, fixed search path, a policy that matches only the given token, and only `app_user` may run it. Add indexes for lists by time on `messages` and `audit_log`. Give `withSchool` a `readOnly` option that runs `SET TRANSACTION READ ONLY` right after the school is set. Add the contracts, the two error codes and the permission entries in `packages/shared`.

**Step 2. Push delivery in the worker.** Split `packages/integrations/src/push/` into types, the fake and an Expo driver. `pushDriver()` reads `PUSH_DRIVER`, refuses `expo` in tests and requires a choice in production, like the WhatsApp driver. The Expo driver sends one request per event, stops waiting after 10 seconds, and turns every answer into a short code. It never passes on Expo's text. Move `apps/worker/src/push.ts` into `apps/worker/src/push/`: the text for each kind, the delivery, the later receipt check, the minute scan and the `push` queue. Delivery first claims the event and checks the recipient, as today. It then picks the phones whose session is still valid. No phone means `skipped` with reason `no_device`. After the commit it calls the driver. It deletes a phone that Expo calls dead, saves the tickets and marks the event `recorded`. An outage is tried three times. Point the API at the new queue.

Texts, titles and where a tap leads. The payload carries only the kind, and the app chooses the screen:

| Kind | Goes to | Title and text (example) | Opens |
| --- | --- | --- | --- |
| `new_student` | trainer | New student · Ravi, daily 7:00 AM from 08 Dec 2026 | My students |
| `schedule_changed`, one class | trainer | Class moved · Ravi, 09 Dec 2026, 6:00 PM. Also "Class cancelled" and "New daily time" | Today |
| `schedule_changed`, calendar or reassignment | trainer | Schedule changed · Open the app to see your classes | Today |
| `message_failed` | owner | WhatsApp message needs attention · Lesson update for Ravi | Home |
| `whatsapp_action_needed` | owner | WhatsApp needs attention · Messages may not go out | WhatsApp settings |
| `receipt_failed`, `report_failed`, `schedule_failed` | owner | A receipt, report or schedule needs attention | Home or Fee collection |

**Step 3. Register a phone.** Add `apps/api/src/modules/devices/` with `POST /v1/devices` and `DELETE /v1/devices` for owners and trainers who are signed in on Android or iOS. School, user, session and platform come from the session. The body holds only the token. This is part of signing in, so it also works in a read-only school. In the app, install `expo-notifications` and read its SDK 58 page first. Add `apps/app/src/push/` with a native file and an empty web file. After sign-in, a card on Home and Today explains what the notices are for. **Turn on notifications** asks the phone for permission, and **Not now** hides the card. A phone that already allowed them registers again quietly at each start. A tap opens the screen from the table above, never an address from the push. Settings (owner) and Today (trainer) show whether notifications are on, with a switch. In Expo Go, or without a project ID, the app says that this build can't receive them. Add `app.config.ts` and the new environment names.

**Step 4. Subscription expiry and the banner.** Add `apps/worker/src/subscriptions.ts` and schedule `subscription.expire` at 19:15 UTC, which is 00:45 IST. It lists schools that are `trial` or `active` past their cutoff. For each one it opens `withSchool`, locks the school row, checks again, sets `expired` and writes an audit entry without an actor. One failing school doesn't stop the others. If Redis loses this schedule or the nightly one, the minute scan restores it. Add `GET /v1/owner/access`, which returns whether the school is read-only, why, and the last usable date. Show one banner above every owner screen, for example: "Your plan ended on 08 Dec 2026. You can still view and export everything, but you can't make changes. Contact us to renew." Suspended schools get their own text. Trainers see that the school can only be viewed and that they should ask the owner, with nothing about plans.

**Step 5. Admin reads.** Under `apps/api/src/modules/admin/` add school detail, messages, jobs, templates and audit. The school list also shows each WhatsApp status. School detail runs in `withSchool` and returns counts only: trainers, students, active enrollments, lessons, receipts and messages in 30 days, phones with notifications, failed pushes in 7 days and the last activity. It adds the WhatsApp state without the token or Meta IDs, and the names and roles of the school's users for the audit filter. The audit search filters by school, user, record type and record ID. Before an entry leaves the server, values under names like token, secret, password, hash or phrase are removed, and plain digests are left out. Failed jobs are parsed with the shared job schemas, so an unexpected payload shows only "Unknown job". All admin answers are sent with `no-store`.

**Step 6. The support view on the server.** Change `paymentHistory` to read a consistent snapshot (`RepeatableRead`, as fee reports do) instead of locking the enrollment. Add `apps/api/src/plugins/support-view.ts`. While routes are registered, it adds the read-only copy of each owner GET route. The copy requires the admin role, looks up the audit entry, sets the school from it, and sends `readOnly: true` in every answer that has that field. Any other method under that address gets 403 `SUPPORT_READ_ONLY`. Add `POST /v1/admin/schools/:id/support` with a reason, and `DELETE /v1/admin/support/:viewId`. An ended or unknown view, or one of another admin, gets 403 `SUPPORT_VIEW_ENDED`.

**Step 7. Admin screens and the support view in the web app.** Add navigation and the screens School detail, Messages, Failed jobs, Templates and Audit log under `apps/app/app/(admin)/`. On School detail, **Open read-only view** asks for the reason. `Sessions` then keeps the view in memory, clears all cached data, and sends owner requests to the support address. The owner screens open with a bar on top: "Support view · Deccan Demo Driving School · read-only · ends 7:45 PM" and **Leave**. **Change password**, **Sign out**, **Edit school name** and exports are hidden there. Leaving, expiry or a page reload returns to the admin screens and clears the cache again.

**Step 8. Walkthrough, documentation, review and pull request.** Run the browser walkthrough below on a fresh disposable pair. Update `docs/ARCHITECTURE.md` (roles, data model, Flow J, push, Admin screens), `docs/DECISIONS.md` (ADR-030 for push delivery and phones, ADR-031 for the support view), `docs/BUILD_GUIDE.md` (the M8 part only), `docs/ANDROID.md`, `README.md` and `.env.example`. Review the whole change against every Code Review Rule. Open a pull request into `main` and don't merge it.

## Concrete Steps

Run from the repository root with Node 26.14.0, pnpm 9.15.9 and Docker.

```sh
git switch m8-push-subscriptions-admin
docker compose up -d --wait
export WHATSAPP_DRIVER=fake PUSH_DRIVER=fake STORAGE_DRIVER=local
pnpm verify                 # expect 6 packages and 420 tests before any change
```

```sh
# Step 1. Read the generated SQL, remove any unrelated change, then add the hand-written part.
pnpm db:migration:new -- --name m8_push_admin
cat packages/db/prisma/migrations/*_m8_push_admin/migration.sql
pnpm db:generate && pnpm db:migrate && pnpm db:migrate -- --test
pnpm --filter @ds/db test
# Step 2
pnpm --filter @ds/integrations add expo-server-sdk
pnpm --filter @ds/integrations test && pnpm --filter @ds/worker test src/push src/schedule.test.ts
# Step 3
(cd apps/app && npx expo install expo-notifications)
pnpm --filter @ds/api test src/modules/devices && pnpm --filter @ds/app test
# Step 4
pnpm --filter @ds/worker test src/subscriptions.test.ts src/heartbeat.test.ts
# Steps 5 and 6
pnpm --filter @ds/api test src/modules/admin src/plugins
# Step 7
pnpm --filter @ds/app test && pnpm build
# After every step
pnpm verify && git diff --check
git add -A && git commit && git push -u origin m8-push-subscriptions-admin
```

The disposable pair for the walkthrough is described in `docs/ANDROID.md` ("Disposable services") and uses `scripts/m4-disposable.sh`. Never reset the development database on port 54329.

## Validation and Acceptance

`POST /v1/devices` and `GET /v1/admin/support/:viewId/owner/settings` answer 404 before their steps, so their tests fail first and pass afterwards. Integration tests use real Postgres as `app_user`, a set clock and fake drivers.

| Test | What it proves |
| --- | --- |
| `hands a phone to its current user only` | Owner and trainer can register. Web sessions, admins, wrong tokens and an added school or user field are refused. A read-only school can still register. Sign-out removes only that phone. |
| `moves a token between schools without showing it` | School B takes over a token of school A. A's other rows stay. With no school set nothing is visible. Only `app_user` can run the function, and it returns nothing. |
| `sends each event once per valid phone` | Two phones, a signed-out phone, an expired session, no phone, a deactivated trainer, a reassigned student and a read-only school. No network call happens inside a transaction. |
| `never puts money or a phone number in a push` | Every kind and every trainer change, with real fees and payments in the database. |
| `removes dead phones and retries an outage` | Dead phone in the ticket and in the later receipt, refused credentials, time limit, three tries, lost job, worker stopped after sending, and receipts checked once. |
| `talks to Expo without repeating a token` | Request shape with a stubbed `fetch`. Errors that quote a token never reach a log, a row or an exception. |
| `expires each due school once` | Before and at the Kolkata midnight, trial, active, suspended, no date, a plan extended at the same moment, a second run, and one school failing. |
| `keeps an expired school readable and exportable` | Every owner write gets `SCHOOL_READ_ONLY`. Reads and a full report export and download work. No message or push leaves. |
| `shows each school only its own numbers` | Two schools with different data. Owner, trainer and signed-out callers get 403 or 401. |
| `lists messages and audit entries without private content` | Filters, order, paging and equal times. No name, phone, text or amount in the message log. |
| `lists failed jobs by ID` | Every queue, an unknown payload and Redis being down. |
| `never returns a stored secret to an admin` | Fill every secret column (WhatsApp tokens, sign-up input, callback payloads, push tokens, password and session hashes, authenticator keys). Call every admin and support route. None of the values appears. |
| `serves every owner read and refuses every write` | Built from the real route list, so a new owner route is covered automatically. Row counts stay the same. A test route that writes inside a GET is refused by Postgres. |
| `ends a support view on time, on leaving and on sign-out` | 29:59 works and 30:00 doesn't. Another admin, an owner and a trainer are refused. Start and end are in the audit log with the reason. |
| `asks once and registers this phone` (app) | Card, permission granted, refused and not asked, Expo Go, no project ID, sign-out and a second user on the same phone. |
| `opens the right screen from a push` (app) | Owner and trainer, app open and closed, and an unknown kind. |
| `explains why the school is read-only` (app) | Expired, suspended, active and trainer texts. |
| `keeps the support view apart from the admin` (app) | Cache cleared both ways, requests go to the support address, no save works, expiry returns to Admin. |

**Browser walkthrough** (this container, simulated drivers, two demo schools):

1. As admin open **Schools → Deccan Demo Driving School**. Check use, WhatsApp status and templates, and that Konkan's numbers differ.
2. **Open read-only view** with a reason. Visit Home, Students, Payments, Schedule, Fee collection and Settings. No save button works. Send one save by hand with the admin's session and get 403. **Leave**.
3. In **Audit log** filter by Deccan and see the start, the reason and the end.
4. In **Messages** and **Failed jobs** find a simulated failed message and a job that failed on purpose.
5. Set Deccan's last usable day to yesterday and run the expiry job. As owner see the banner on every page, fail to save a holiday, and export and download the fee report. Extend the date and save again.
6. As owner move a trainer's class. Check that one push event is recorded for that trainer and none for the other school.

**Mac only, by the product owner.** Neither is part of the pull request's evidence:

- *DrivingSchoolTest.* In Expo Go, sign in as trainer and owner. The app says that this build can't receive notifications, the banner and texts fit the screen, and nothing crashes.
- *Real push to your phone.* Needs an Expo project, a Firebase project with its key uploaded to Expo, the app ID, a local build on the phone, and `PUSH_DRIVER=expo` on the Mac only. Then the owner moves a class on the web and the trainer's phone gets the push. Step 8 writes the exact steps in `docs/ANDROID.md`. Set the driver back to `fake` afterwards.

## Idempotence and Recovery

- The migration only adds columns, indexes, a function and two policies. Undo it with a new migration, never by editing it. Rehearse the upgrade and a clean install on disposable databases first.
- Registering the same phone again changes nothing but its last-seen time. Deleting it twice is fine.
- A push job can run twice. The claim on the event row decides which worker continues, and a claim older than two minutes is taken over.
- Expiry, receipt checks and scans can be repeated at any time.
- If Redis is emptied, the minute scan adds missing jobs and schedules again. The failed-jobs list is lost then, but the records keep their own `failed` status.
- To stop real pushes at once, set `PUSH_DRIVER=fake` and restart the worker.
- If a step is half done, `git status` shows it. Return to the last pushed commit and repeat the step.

## Artifacts and Notes

Baseline on `c5eba85` (2026-12-26):

```text
shared 29 passed · integrations 25 · app 59 · db 84 · api 102 · worker 121
Tasks: 6 successful, 6 total
```

Support view check with a script outside the repository. It copied all 24 owner GET routes, called them with an admin session on the demo data, and ran each in a read-only transaction. A 25th route was a deliberate mistake: a read that writes.

```text
18 routes  200, with readOnly=true wherever that field exists
 4 routes  their usual "not there yet" answer: no logo, receipt not printed, no export
 1 route   not reached, because the demo enrollment has no class (free slots of one class)
 1 route   500, enrollments/:id/payments: cannot execute SELECT FOR SHARE in a read-only transaction
 mistake   500, cannot execute UPDATE in a read-only transaction, school unchanged
 POST, PATCH, PUT, DELETE  404, no such routes
```

Phone handover check in a rolled-back transaction, as `app_user` with RLS on:

```text
A phones before 2 · B sees of A 0 · B's insert of the same token fails on the unique index
after device_token_release: B phones 1 · A phones 1 · function returned nothing · no setting left behind
```

Step 6 fixes the payments page and turns the 404 into a clear 403.

Browser walkthrough on 27 Dec 2026, in Chromium, with the exported web app, real Postgres and Redis, and fake drivers. No console error and no failed request, except the refused saves that were sent on purpose.

```text
1  Deccan 4 trainers, 9 students, 4 receipts, 1 failed message, 1 phone · Konkan 2, 6, 3, 0, 0
2  Support view: 11 pages open under the bar, every button that saves is off
   sent by hand: PATCH and POST to the support address 403 SUPPORT_READ_ONLY, owner address 403 FORBIDDEN
   Leave, a page reload and a view set back by 31 minutes return to the admin pages; the old address answers 403
3  Audit log: opened with the reason and end time, and left
4  Messages: the failed receipt without name, number or amount · Failed jobs: one unknown job without its content, one push job with its record ID
5  Last usable day yesterday: read-only at once, expired by the job with an automatic audit entry
   banner on 10 owner pages · Excel report exported and downloaded · later date: saving works again
   suspended: the owner reads why, the trainer only that the school is read-only
6  Moving a class: schedule_changed recorded for that trainer, 1 phone · no push for Konkan · no token in any log
```

## Interfaces and Dependencies

**Endpoints**

| Method and path | Role | Returns |
| --- | --- | --- |
| `POST /v1/devices` `{ expoPushToken }` | owner, trainer (native) | 204 |
| `DELETE /v1/devices` | owner, trainer (native) | 204 |
| `GET /v1/owner/access` | owner | `{ readOnly, reason: "expired" \| "suspended" \| null, lastUsableDate }` |
| `GET /v1/admin/schools` | admin | as today, plus `whatsapp` status per school |
| `GET /v1/admin/schools/:id` | admin | school, use, WhatsApp state, users (name and role) |
| `GET /v1/admin/messages?schoolId&show&cursor&limit` | admin | message log |
| `GET /v1/admin/jobs?queue&page` | admin | failed jobs and counts per queue |
| `GET /v1/admin/templates` | admin | definitions and status per school |
| `GET /v1/admin/audit?schoolId&actorId&entity&entityId&cursor&limit` | admin | audit entries |
| `POST /v1/admin/schools/:id/support` `{ reason }` | admin | 201 `{ id, schoolName, expiresAt }` |
| `DELETE /v1/admin/support/:viewId` | admin | 204 |
| `GET /v1/admin/support/:viewId/owner/…` | admin | the matching owner answer, read-only |

Admin routes name a school in the path or query because an admin belongs to none. No owner or trainer route does.

**Error codes:** `SUPPORT_READ_ONLY`, `SUPPORT_VIEW_ENDED`.

**Database:** `push_events.reason`, `push_events.tickets`, `device_token_release(text)` with its policies, and time indexes on `messages` and `audit_log`. The table count stays 23.

**Functions:** `withSchool(schoolId, fn, { readOnly: true })`; `pushDriver(env)` returning `{ name, send(message), receipts(tickets) }`; `deliverPush(job, driver, finalAttempt)`; `checkPushReceipts(driver, at)`; `expireSchools(at)`; `installSupportView(app)`.

**Jobs:** queue `push` with `push.send` and `push.receipts` (every 15 minutes); `subscription.expire` (19:15 UTC, 00:45 IST).

**Environment.** Existing: `PUSH_DRIVER` (`fake` or `expo`) and `EXPO_ACCESS_TOKEN` (optional, worker only). New and blank by default: `EAS_PROJECT_ID`, `ANDROID_PACKAGE`, `IOS_BUNDLE_ID`, `GOOGLE_SERVICES_JSON` and `EXPO_PUBLIC_SUPPORT_CONTACT`. `google-services.json` goes into `.gitignore`.

**Dependencies.** Both are already on the approved list in `docs/DECISIONS.md`: `expo-server-sdk` (used by the worker through `@ds/integrations`) and `expo-notifications` (installed with `npx expo install`). No other package is needed.
