# M7: Connect each school to WhatsApp and track delivery

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

An owner opens **Settings → WhatsApp** on the web or in the shared Expo app, connects the school's own number and sees what remains before sending can start. A trainer ticks a lesson. The student receives a progress update only after the 60-second Undo window. An owner can see delivery, understand why an update was skipped, retry an eligible failure and still download a receipt if messaging is unavailable. A student's STOP applies at that school, including to queued work.

Demonstrate this first with two synthetic schools, a simulated connection and signed local callbacks. Nothing goes to a recipient. A separate, authorized Meta test is needed to prove actual delivery. The platform administrator signs in on the web with email, password and an authenticator. No platform sender, SIM registration or change to admin authentication is necessary.

## Progress

- [x] (2026-12-24 23:45 IST) Confirmed the clean existing `m7-whatsapp` checkout at `75779e9`. Read root and package instructions, repository checklists, architecture, decisions, build guide, research notes, Android instructions, plan rules and the M6 plan.
- [x] (2026-12-24 23:47 IST) Traced admissions, lesson ticks and undo, payments, PDF publication, outbox recovery, consent, session guards, storage and owner screens. Verified all three local test database targets and the Redis target. Started Docker Desktop and the two existing services. Baseline `pnpm verify` passed.
- [x] (2026-12-24 23:52 IST) Drafted the only changed file, `docs/plans/M7-whatsapp.md`. Opened a separate setup conversation for the owner. No live setup.
- [x] (2026-12-24 23:52 IST) Checked the 12 sections in order, eight shell examples for syntax, sample response and whitespace. Repeated `pnpm verify` with only the plan added. All 290 existing tests passed.
- [x] (2026-12-25 00:22 IST) Owner approved all seven local steps including ADR-009 and the owner test. Rechecked test targets and service health.
- [x] (2026-12-25 01:01 IST) Step 1. Defined contracts, consent checks, five templates and both drivers. Merged to `main` in pull request 9 with a failing typecheck. Repaired the encryption binding test in `packages/integrations/src/whatsapp/whatsapp.test.ts`. `pnpm verify` passed 303 tests: 27 shared, 20 integrations, 49 app, 76 DB, 80 API and 51 worker.
- [x] (2026-12-25 01:15 IST) Step 2. Added migration `20261224193910_m7_whatsapp`, `packages/db/src/whatsapp.ts`, database tests and factories. Rehearsed the upgrade from a seeded M6 database and a clean install on disposable pairs. Accepted ADR-009, added ADR-029 and updated Architecture. `pnpm verify` passed 312 tests.
- [x] (2026-12-25 01:32 IST) Step 3. Added the signed callback route in `apps/api/src/webhooks/whatsapp.ts`, the narrow guard exemption in `apps/api/src/plugins/signed-webhook.ts`, payload parsing and signatures in `packages/integrations/src/whatsapp/{webhook,signature}.ts`, and the inbound consumer, identity, status and recovery code in `apps/worker/src/whatsapp/`. The first test failed with 404 before the route existed and passes with 401 now. 338 tests pass.
- [x] (2026-12-25 01:43 IST) Step 4. Added `apps/api/src/modules/owner/whatsapp/`, the server configuration in `packages/integrations/src/whatsapp/config.ts`, and `apps/worker/src/whatsapp/{account,connect,health,probe,send,sweep,queue}.ts`. The sending core arrived here because the owner test needs it. Checked the rules by breaking them: 22 of 22 deliberate faults across Steps 3 and 4 fail a named test.
- [x] (2026-12-25 01:53 IST) Step 5. Added `apps/api/src/modules/messages/delivery.ts` and `apps/worker/src/whatsapp/{student-message,callback}.ts`, switched the three producers to `m7_*` rows, and let the winning receipt render release its message. 33 of 33 deliberate faults across Steps 3 to 5 fail a named test. One of them first went unnoticed and led to a new test.
- [x] (2026-12-25 02:12 IST) Step 6. Added message history, failures, receipt status and resend in `apps/api/src/modules/owner/whatsapp/history.ts`. Added `apps/app/src/api/hooks/whatsapp.ts`, `apps/app/src/owner/whatsapp/` and the `settings/whatsapp` screen, and updated Home, Settings, the student profile and payments. Installed `expo-web-browser` 58.1.0. `pnpm verify` passed 419 tests and `pnpm build` completed six builds. All 37 deliberate faults fail a named test. Four of them first went unnoticed and led to stronger tests. The Expo pages named in this step were read after the code was written (see Surprises).
- [x] (2026-12-25 02:21 IST) Step 7, web. Added the local-only helper `apps/worker/src/whatsapp/demo.ts` and ran the whole web walkthrough in Chromium on a fresh disposable pair (see Artifacts). It found one layout defect, now fixed: long choices ran off a 360 px screen. Updated `README.md`, `docs/ANDROID.md` and `docs/ARCHITECTURE.md`. Reviewed the whole change against the Code Review Rules, which found and fixed one lost STOP (see Surprises). `pnpm verify` passed 420 tests: 29 shared, 25 integrations, 59 app, 84 DB, 102 API and 121 worker. All 41 deliberate faults from Steps 6 and 7 fail a named test. The production builds and an Android bundle compile. The bundle holds the browser handoff and not Meta's script.
- [x] (2026-12-25 02:41 IST) Merged to `main` in pull request 10. Its checks pass, so `main` is green again.
- [x] (2026-12-25 10:33 IST) Step 7, Android. Ran the DrivingSchoolTest walkthrough on the owner's Mac in Expo Go 58.0.7, from `307877c`, with a fresh disposable pair, the real clock and the fake drivers (see Artifacts). The handoff in the emulator's test browser, the owner test, delivery, resend, STOP and the touch targets passed. Back from that browser opened Expo Go's own home, so the return used Recents (see Surprises). Changed `docs/ANDROID.md` and this plan. `pnpm verify` passed 420 tests. The real Meta test below is still open, so `WHATSAPP_DRIVER` stays `fake`.
- [x] (2026-12-25 12:06 IST) Prepared live acceptance on the owner's Mac, with the company's new SIM connecting by coexistence (see Decision Log). Added `packages/db/seed/live.ts`, which creates one school with no students and refuses any other environment. Created the loopback-only containers `ds-live-postgres` (54349) and `ds-live-redis` (63819), applied eight migrations, and wrote a gitignored `.env.meta` and the live school. Installed `cloudflared`. A local smoke test with placeholder Meta IDs passed: health, a verify handshake that answers 200 or 403, and 401 for a wrong or missing signature with nothing stored. Nothing was sent to Meta.
- [x] (2026-12-26 10:02 IST) Read Meta's current pages for the live test (see Surprises) and ran the web app and the API on one local HTTPS address, with the live driver and placeholder Meta IDs. Sign-in, a full reload and the WhatsApp page worked in Chromium. A missing or wrong signature got 401 and stored nothing. No tunnel was opened and nothing was sent to Meta.
- [ ] (2026-12-24 23:52 IST) Run live acceptance as described in Validation and Acceptance, once the owner has the Meta app and has filled in `.env.meta`. Keep App Review recording and submission separate.

## Surprises & Discoveries

`docs/DECISIONS.md` still marks ADR-009 Proposed. The Architecture section “Phase 1 scope and open decisions” asks for confirmation. The business model affects who controls the number and pays the bill.

Flow H asks for a test before the account is connected. Rule 7 blocks all student templates before connection. `packages/shared/src/contract/schools.ts` accepts email-only owners, and `packages/db/seed/demo.ts` creates them. A test cannot assume a login phone exists or that it differs from the school sender.

The M4 and M5 message writers already populate the five business events. A queued historical record means delivery was disabled. `apps/api/src/modules/owner/payments/queries.ts` recognizes only `m5_payment`, and the strict payment contract accepts only queued, skipped or null. `apps/worker/src/receipts/jobs.ts` currently finishes at file publication. Scanning every queued row would deliver old messages.

`apps/api/src/plugins/{auth,app-version}.ts` protect /v1 routes by default. Meta has neither an application session nor an app version. `packages/db/prisma/schema.prisma` has a unique phone number ID, a non-unique student WhatsApp identity index and no durable callback record. Both server development tasks in `turbo.json` lack Meta settings. `apps/app/package.json` uses Expo 58 and lacks `expo-web-browser`.

The first version of Step 1 referred to an undeclared `args` in the encryption test. The assertion only expected any error, so the test passed at runtime on a `ReferenceError` while `tsc` failed. The test now matches the authentication error. The encryption itself was correct.

Prisma generated an unrelated rewrite of the `schools.working_days` default. It was removed after review. `prisma migrate dev --create-only` refuses to warn without a terminal, so the migration was generated in a pseudo-terminal.

Meta's documentation site is not reachable from the cloud container. Public search results of its reference pages name `contacts[].user_id`, `messages[].from_user_id`, `statuses[].recipient_user_id`, `system.user_id` and `system.previous_user_id`, and say that phone fields can be missing. No complete official example was read. Treat these shapes as unverified until live acceptance. The parser accepts every identifier as optional.

Running API tests against a database that another suite had not just emptied exposed a fixed phone number ID in a new test. The API suite shares its database between files, so its fixtures now use random identifiers.

The Expo documentation site was blocked in the cloud container at first, so the new screens followed the type definitions that ship with the installed packages. The owner allowed the site at the end of Step 7. The SDK 58 pages for WebBrowser, Router and Crypto match how the screens use them, and nothing had to change. The browser module is part of Expo Go.

Two facts about Meta's sign-up popup need checking in live acceptance. Architecture says the browser receives the code, account ID and phone number ID. A partner guide says that the coexistence event can leave out the phone number ID. If so, the default choice would stop with "Meta did not return a phone number", and the server would have to look the number up in the account. Sources also disagree on whether v4 still wants `sessionInfoVersion`. The screen does not send it.

The address for adding a payment method was first a guess. Meta's guide for customers of a Tech Provider names the WhatsApp Manager overview page, so the screen now links there. This comes from a search summary of that guide, not from the page itself.

The final review found that a STOP could be lost. A student's WhatsApp ID can change, and Meta does not promise that the change arrives before the next message. A STOP sent under the new ID with a hidden number was stored unassigned, and the later change linked the student without applying it. Both ways of linking an ID now share one rule for an earlier STOP. The review also stopped showing the error of an old sign-up beside a working connection.

The walkthrough's worker first looked for Chromium in a folder with another version, so no receipt was rendered. The receipt message stayed queued, as designed. After a restart with the correct path, the worker recovered the receipt and sent it within 15 seconds without a manual step.

PostgreSQL evaluates check constraints on the insert half of `INSERT … ON CONFLICT` even when the row exists. Reconnecting the same connected number through Prisma's `upsert` therefore broke `whatsapp_accounts_connected_check`. The job now reads the locked row and then updates or creates it.

On DrivingSchoolTest, Back from the browser closed it and opened Expo Go's own home (`host.exp.exponent/.experience.HomeActivity`) in a new task. The app's `ExperienceActivity` kept running in its own task, and Recents returned to it with the WhatsApp screen refreshed. This matches `expo-web-browser` 58.1.0. With its defaults, `openBrowserAsync` opens the browser from `BrowserProxyActivity` in a separate task, and when the browser closes, that activity opens the package's launch activity (`returnToMainApp`). In Expo Go that is Expo Go's home, and in a development or store build it is the app. Expo Go ships its own copy of the module, so this is likely but not proven. Back was not tried in a development or store build.

The emulator's only browser is WebView Browser Tester 124. It has no Custom Tabs, the in-app browser view that `expo-web-browser` prefers, but `openBrowserAsync` still opened it at the exact address. Its address bar kept that address while the page moved to sign-in and back, so the sign-in address could not be read on Android. `continues to WhatsApp settings only for an owner who came from that page` in `apps/app/src/auth/screens.test.ts` covers its fixed keyword.

25 Dec 2026 is the seed's demo holiday, so every tick on Android was an extra lesson through the owner override. A second extra lesson on the same day first asks "Record another lesson in this class?". The tick meant to leave a lesson message waiting for STOP opened that prompt, and `demo.ts stop` ran before **Confirm second lesson** was tapped. No lesson message was waiting when STOP arrived, so the Android run did not check that STOP cancels one. The web walkthrough and `honors %s once and cancels only what has not been sent` in `apps/worker/src/whatsapp/inbound.test.ts` cover it. The confirmed lesson after STOP was skipped.

Meta's test number cannot run the live test that `docs/BUILD_GUIDE.md` first described. The code connects a sender only through Embedded Signup, and `verify()` refuses a number that is not Indian (`packages/integrations/src/whatsapp/meta.ts`, `packages/shared/src/phone.ts`). Meta's test numbers are usually US numbers. The demo seed's students are also opted in with valid-looking `+9199999…` numbers, so a live run must never use the demo schools.

Meta's pages, read on 26 Dec 2026, change the live test:

- The popup can't connect a number that is on the WhatsApp Business app until App Review gives the app Advanced Access (codes 2655111, 3441107 and 3441126 in Meta's [list of sign-up errors](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/errors)). Coexistence therefore can't be part of the first live test.
- The popup refuses an account in the business portfolio that owns the app (3441128), so the test school needs its own portfolio. One person can create two.
- The page that opens the popup must use HTTPS, and its domain must be listed under Allowed domains and Valid OAuth redirect URIs. Meta doesn't support a page on `http://localhost`.
- Once the app is published, the popup shows only permissions with Advanced Access. An unpublished app may miss real webhooks.
- The pages contradict each other on what happens before App Review when someone with a role on the app connects another business's account. Some say that it works, others that the calls get error 200. Only a real try can show it.
- Meta retired access verification on 9 Oct 2026.

## Decision Log

**2026-12-24 · Proposed for approval.** Follow Architecture “WhatsApp design” and ADR-009. Our company is the Tech Provider, the software provider that connects customers through Meta. Each school owns its WhatsApp Business Account (WABA), number, templates, token and direct Meta billing. Offer Embedded Signup v4, Meta's hosted connection process. Default to coexistence, which keeps the school's existing WhatsApp Business app available for replies. Also support an unused number. No company-wide sender, new inbox or admin send controls. Reserve the operator's SIM until its intended use is clear. Use only synthetic identifiers in development.

**2026-12-24 · Proposed for approval.** For the checklist, an authenticated owner requests a short-lived challenge. The owner sends that phrase from a separate WhatsApp account they control to the school. Only a signed inbound match authorizes a single fixed, non-template confirmation to that conversation. Mark the test passed on a matching delivered or read callback. No arbitrary destination, student content, sixth template or relaxation of the four consent and connection conditions. Require the owner's explicit action in live mode. Simulate both ends locally. If this flow or reliable billing evidence is unavailable with the selected Meta account, surface the pending requirement and resolve it before live activation. Never infer success from opening a link.

**2026-12-24 · Proposed for approval.** Use a narrowly scoped database lookup modelled on ADR-020 to resolve a verified provider phone ID. Keep all callback data within its school. Keep M5 payment responses compatible by obtaining live delivery states from a separate owner query. Block automatic repetition when a send may have reached Meta but the result was lost. A request timeout alone cannot prove a message was rejected.

**2026-12-24 · Work boundary.** Approval of the implementation covers code, offline tests, disposable migrations and local walkthroughs. Do not register a number, change accounts, expose a tunnel, use real recipients, send real pushes or messages, make payments, submit templates or App Review, or publish Git changes as part of those checks. Keep the personal device and USB forwards untouched.

**2026-12-25 · Owner instruction.** Commit and push each finished step to `m7-whatsapp`. This replaces the earlier instruction to leave the work uncommitted. Open no pull request without a separate request. Work now runs in a Linux cloud container with Node 26.14.0, Postgres 17 and Redis 7 from the repository's compose file. The Android walkthrough still needs the owner's Mac.

**2026-12-25 · Opt-out has no way back in M7.** Architecture keeps every opt-out in force and defines no opt-in keyword. Keep STOP permanent per school and student until the owner decides otherwise.

**2026-12-25 · A callback needs no claim.** Its whole effect is one database transaction under the school lock, with no external call. A second worker waits for the lock and then finds the event processed. `whatsapp_callbacks` therefore omits the proposed `claim_id` and `claimed_at`.

**2026-12-25 · The generation follows the assignment.** A signup that verifies the WABA and number already in use renews the token and keeps the existing `generation_id`. Late delivery reports still match and the owner test stays valid. Any other assignment uses its own signup attempt as the generation.

**2026-12-25 · The database enforces the boundaries.** Check constraints require proof before `connected`, keep synthetic and live identifiers apart, erase secrets with their stage and define the exact shape of rows that can be sent. A partial unique index links one WhatsApp identity to one current student. `whatsapp_attempts.session_id` is not a foreign key, because sessions may be pruned while an attempt must remain as the generation.

**2026-12-25 · Store our own form of an event, not Meta's payload.** The API parses the verified body once and seals only the identifiers, time, text, status and error code that processing needs. Names, media, prices and unknown fields are dropped. The worker never reads Meta's JSON.

**2026-12-25 · An unassigned STOP still counts.** A person who hides their number can send STOP before we know which student they are. Keep the text unassigned. When a later event links that ID to a student, apply the STOP from the time it was sent, unless the student gave consent afterwards.

**2026-12-25 · A conflict settles itself after a correction.** An event that points to two people stays failed with its payload. Changing the student's phone or a confirmed ID change returns such events to the queue.

**2026-12-25 · A signup lasts 30 minutes.** Meta's popup can include creating a business and verifying a phone. The attempt still works once, for one owner and one web session. The owner test phrase lasts 10 minutes.

**2026-12-25 · Before the first connection, a gap is a waiting step. Afterwards it is a problem.** Pending templates, billing, the number and the test keep a new account `connecting`. The same gap in an account that was once connected sets `action_needed`. Rejected, paused or disabled templates, a red quality rating and lost access always need action. If Meta omits billing from an answer, earlier proof stands.

**2026-12-25 · Health jobs are not retained after failure.** They repeat and hold no record to review. A retained job would block the next check, because the job ID is stable.

**2026-12-25 · A failed PDF ends its message too.** When a receipt can't be rendered, its queued message becomes `failed` with `receipt_unavailable` in the same transaction. The existing receipt alert covers both, so the owner gets one push.

**2026-12-25 · Installed apps get no status for a queued message.** They show `queued` as "Delivery disabled", which was true only before M7. The strict payment response therefore returns null for a queued `m7_payment` row. Newer apps read delivery from `/v1/owner/whatsapp/receipts`.

**2026-12-25 · The course message reads the balance when it leaves.** Every send of `course_completed` recalculates the fee status from valid payments. Receipts keep the figures from the time of payment.

**2026-12-25 · A resend uses today's contact.** The usual cause of a failure is a wrong number, and the owner corrects it first. The new attempt therefore takes the student's current phone, the current sender and the current template version. It passes the full gate again before it is sent. Queued messages still never follow a changed number.

**2026-12-25 · The list settles a lost resend answer.** The next press repeats the same request ID. If the refreshed history shows that the message can't be sent again, the server did accept it, and the error disappears.

**2026-12-25 · Sign-in continues to WhatsApp settings.** The mobile app opens that page in a browser that is often signed out. The login page receives a fixed keyword, never an address, and only an owner continues there.

**2026-12-25 · A failed try to replace a number is mentioned for one day.** The current number keeps working, so the screen says that the last try did not work and then lets it go. A sign-up that set up the current account no longer explains it once health checks pass.

**2026-12-25 · Say why the owner test failed.** `whatsappStateSchema` gained `testReason`, so the screen can explain a hidden number, the school's own number or an expired phrase.

**2026-12-25 · Owner instruction.** M7 is merged but not ready for real schools. Keep `WHATSAPP_DRIVER=fake` everywhere until the Android walkthrough and the real Meta test are both done and ticked in Progress. The Meta test itself needs `meta`, but only on the owner's computer, with Meta's test number and their own phone.

**2026-12-25 · Owner decision.** Run live acceptance with the company's new SIM, which already runs the WhatsApp Business app, connected by coexistence. This replaces Meta's test number in the instruction above (see Surprises). The SIM becomes the company's own test sender and is no longer reserved for a school's fresh number flow. Because a number serves one business (RESEARCH_NOTES §1.1), it can't later send for a school. The run uses its own containers, a gitignored `.env.meta` and a school with no students, so a real message can reach only a student the owner adds.

**2026-12-26 · Owner decision.** Run live acceptance with a second Indian SIM that is not on WhatsApp, connected with **Use a new number that is not on WhatsApp**. This replaces the company SIM above, which Meta can't connect by coexistence before App Review (see Surprises). The company SIM stays on the WhatsApp Business app for the coexistence check after App Review. The second SIM can't be used in WhatsApp while it is connected, and Meta doesn't let anyone delete a number within 30 days of its last paid message.

## Outcomes & Retrospective

All seven local steps are built. An owner can connect a number, prove it, see each message and resend a failed one. Students' STOP, consent and the 60-second Undo window hold at the moment of sending.

What the evidence covers:

- **Simulated.** Tests and both walkthroughs, in a desktop browser and on DrivingSchoolTest, use the fake driver. Signed callbacks go through the real webhook, database, queue and worker.
- **Stubbed HTTP.** The live driver's requests are checked against recorded shapes. Meta has not received any of them.
- **Not done.** No message through Meta, no real sign-up popup and no App Review. `docs/BUILD_GUIDE.md` lists the live checks for M7. `WHATSAPP_DRIVER` stays `fake` until the real Meta test is also recorded and ticked in Progress.

Meta has confirmed none of the following. Check them first in live acceptance:

- the coexistence event names the phone number, not only the account;
- the popup accepts the option names in `meta-signup.ts`;
- webhooks use the field names in `webhook.ts` for people who hide their number;
- `primary_funding_id` on the WhatsApp account shows that a payment method exists. If it does not, the school stays on "Waiting for Meta to confirm the payment method" and never sends;
- a new number registers with the PIN that the owner chose;
- Meta's popup works in the browser view that the mobile app opens. Until that is known, connect on a computer.

Not checked: the handoff in a browser with Custom Tabs, such as Chrome, and whether Back returns to the app in a development or store build. The emulator has only a WebView test browser, and in Expo Go Back opens Expo Go's home (see Surprises).

Left for M8: sending the owner alerts (`message_failed` and `whatsapp_action_needed`) as real pushes, and WhatsApp status and message logs in Admin.

## Context and Orientation

Read `AGENTS.md`, `apps/{api,worker,app}/AGENTS.md`, `packages/db/AGENTS.md`, `.agents/skills/{add-api-endpoint,add-tenant-table,verify-change}/SKILL.md`, `docs/{ARCHITECTURE,DECISIONS,BUILD_GUIDE,RESEARCH_NOTES,PLANS,ANDROID}.md` and `docs/plans/M6-fee-collection-reports.md`. The M7 scope is in the build guide. Architecture Flows H and I cover signup, health, signed callbacks, delivery and opt-out. Flows A–C and E–G cover events and cancellations. Flow J blocks sends immediately on expiry or suspension. Real push and cross-school admin dashboards belong to M8.

PostgreSQL row-level security (RLS) hides rows outside the school selected inside a transaction. Use the authenticated session and `req.withSchool` for owners, `withSchool` in jobs and only the supplied transaction client. A scheduler may page school IDs with `withPlatform` via `apps/worker/src/paging.ts`. No request may choose a school ID. Read-only plans still receive opt-outs and status updates. Audit all account and student mutations in their transaction, including automated changes. Exclude credentials and raw provider data from audit.

An outbox is a durable row saved with a business change. `apps/api/src/plugins/{school-context,after-commit}.ts` collect jobs in that transaction and publish to BullMQ, the Redis-backed job queue, after commit. `apps/worker/src/{index,paging,receipts/queue,receipts/sweep,reports/sweep}.ts` provide startup, minute recovery, pagination and retained failure handling. Claims are unique attempt IDs that prevent an old worker from overwriting a newer result. Never call external services or render files inside a transaction.

The existing `whatsapp_accounts`, `whatsapp_templates`, `students`, `messages`, `receipt_files`, `push_events` and `audit_log` models already cover much of M7. A business-scoped user ID (BSUID) identifies a person within one WhatsApp business even when their number is hidden. The provider message ID identifies one transmission. The local idempotency key identifies an intended outbound record on repeat execution. Keep these identities distinct. Cite `docs/RESEARCH_NOTES.md` sections 1.1–1.5 and 1.8–1.10 in code where the behavior depends on them. Flag provider discrepancies to the owner.

## Plan of Work

**Step 1. Contract and drivers.** Add strict Zod contracts in `packages/shared/src/contract/whatsapp.ts`, re-export them and add owner permissions and errors in `packages/shared/src/{contract/auth,errors}.ts`. Extract `apps/api/src/modules/messages/gate.ts` into `packages/shared/src/whatsapp.ts` with structural inputs so API and worker agree. Preserve opt-in, no previous opt-out, age at admission in Kolkata and guardian name, phone and consent for minors, connected account, and a writable school. Use `@ds/shared/time` for every clock reading. Reuse Indian phone normalization, integer paise, `formatINR`, `formatDate` and `formatSlot`.

Add `packages/integrations/src/whatsapp/{index,templates,fake,meta,crypto}.ts` and export the package subpath. Encode the five English Utility definitions below in code with explicit parameter order, version, sanitized examples and correct PDF headers. Keep money labels from the existing producers, including a single ₹. Check provider template name, language, category, version and components before reuse. Require approval before switching wording. Generate document examples from synthetic data only. The fake records calls and allows deterministic errors and delivery callbacks without network. The Meta driver uses injected fetch, the configured Graph version, fixed HTTPS hosts, bounded responses, deadlines, safe errors and Zod validation. Test it with a stub transport. Keep app secrets, registration PIN, tokens and codes server-side after handoff. Never echo them or include them in request logs, URLs visible to clients, jobs, query caches or fixtures. Use authenticated AES-256-GCM encryption with a fresh nonce and bind school, purpose and connection attempt to the ciphertext. Keep admin TOTP encryption separate. Validate dev and production configuration in the correct process, default to fake locally and fail closed on missing live configuration. Update `turbo.json` and safe comments in `.env.example`. Leave `.env` untouched.

**Step 2. Persistence and routing.** Start with an M6 disposable seed. Extend `packages/db/prisma/schema.prisma` and `packages/db/src/index.ts` as specified below. Generate one create-only migration, inspect every line and preserve the seven applied migrations. Add state checks, composite references, indexes, grants and forced RLS with both policies on each new table. Expand the push kind check by validating a superset before swapping, as in M6. Reject unrelated default changes and accidental drops of policies, triggers, functions, partial indexes, checks or `no_trainer_overlap`. Do not backfill old messages into delivery.

Implement `packages/db/src/whatsapp.ts` using the internal `withUnscopedUser` for exactly one tagged call to the approved routing function, following `packages/db/src/auth.ts`. Only return a school UUID for the exact verified active mapping. The function runs with its owner's restricted rights (SECURITY DEFINER), fixed search path, qualified names, an exact transaction-local SELECT policy for `app_owner` under forced RLS, restored prior lookup value and execution granted only to `app_user` among runtime roles. No raw client exports or general lookup endpoint. Revalidate the phone ID, WABA and connection under `withSchool` before storing. Extend `packages/db/test/{tables,helpers,rls.test,schema-guard.test,whatsapp.test}.ts`. Rehearse both upgrade and empty deployment. With approval, append ADR-029 recording the resolution of ADR-009, lookup and test boundaries, and update Architecture data model, Flows H/I and security in the same step.

**Step 3. Public callbacks.** In `apps/api/src/{server,plugins/auth,plugins/app-version,webhooks/whatsapp}.ts` isolate the exact GET and POST callback with explicit route config, path and method checks. Disable auto HEAD and leave all other guards intact. GET checks subscribe mode, verification token and challenge. POST checks a single correctly formed signature over the bounded original Buffer using HMAC-SHA256 and constant-time comparison before JSON parsing. Reject invalid signatures with 401 and no writes or jobs. Validate signed envelopes, split entries by verified account and event, preserve only each school's payload and deduplicate in the database. Return 200 after durable storage, without waiting on Redis or processing. Register the inbound consumer and extend the post-commit publisher for this job in this step. Publish IDs after commit with error handling and recovery. Return a retryable error for persistence failure. Ignore unknown accounts without revealing matches. Replay a partially committed mixed batch safely.

Process `whatsapp.inbound` in `apps/worker/src/whatsapp/{inbound,status,identity}.ts`. Match phone and BSUID only within the verified school and business. Normalize Indian numbers. Learn a missing identifier on a unique consistent match, handle `user_changed_user_id` using the prior identity, and never merge students or replace a conflicting identity by guesswork. Keep unmapped inbound text unassigned. Isolate conflicting matches for review and block affected sends until resolved. Store inbound text and system records without adding inbox UI. Distinguish coexistence echoes from student replies. Match whole STOP, UNSUBSCRIBE or बंद after case and whitespace normalization. Under the school write lock, preserve the first opt-out time, audit the change, and skip pending templates for that student. Profile edits cannot lift it. Pending signed opt-outs must block dispatch even if the inbound job is delayed. Handle repeated, early and out-of-order callbacks by provider ID, verified account and attempt. Preserve delivered and read evidence against stale failures. Retain unmatched early statuses for reconciliation. Clear processed callback payloads after applying their effects, retaining dedupe evidence. Keep failed payloads private for recovery.

**Step 4. Connection and health.** Add `apps/api/src/modules/owner/whatsapp/{routes,schema,service}.ts`, `apps/worker/src/whatsapp/{connect,health,probe,queue,sweep}.ts` and wire `apps/api/src/plugins/after-commit.ts` and `apps/worker/src/{index,push,receipts/queue}.ts`. Start a short-lived, one-use signup attempt bound to the current owner, session and school. Validate its completion only from the same web session and allowed origin. Encrypt the code and any required new-number PIN in a durable request. After commit exchange the code on the server, verify token scope, account ownership and phone membership before binding provider IDs, subscribe the app, register only a new number and reconcile the five definitions. Reject conflicting assignments, unverified IDs, expired attempts and stale jobs. Never displace a working connection with unverified input. Fence each operation by attempt, persist completed stages and discard credentials promptly. A lost single-use exchange requires a fresh signup if no token was safely persisted.

Show connection progress, school display name and number, template approval with reasons, Meta billing link and status, and the owner test. Poll while connecting with backoff. Require evidence for all three items and a healthy registered number before marking connected. For the challenge, bind a random single-use value to the account, owner and ten-minute deadline. Rate-limit requests, reject self-sends, ambiguous identities and expired or replayed challenges. A matching signed message creates the fixed confirmation outbox row. Disallow other non-template sends. Simulate this through the same handlers in fake mode. Clear proof on account replacement. Check quality, number, billing, credentials and templates hourly. Record actionable faults as `action_needed`, suppress sends, audit and alert the owner once per problem transition. Do not treat a transient poll error as success. Re-evaluate after correction, retaining proof only for the same verified assignment. Keep data available for M8's admin views.

**Step 5. Delivery.** Adapt `apps/api/src/modules/{ticks/messages,owner/payments/messages,owner/payments/service,owner/admissions/service,owner/students/service}.ts`. Emit one row per new event with its existing deterministic key. Reuse existing transactional producers. Pin the recipient contact, sender generation and template version. Keep the original financial snapshot. Refresh the course completion fee status from valid payments immediately before its first send. Save a skip reason at creation for any gate failure, including `whatsapp_not_connected`. Never revive skipped rows on subsequent connection. Collect welcomes immediately, lesson and course rows with the same 60-second deadline, and paid messages only after publication of a ready original. Publish IDs after commit with a BullMQ delay calculated from `sendAfter`. Preserve prior keys and cancellation logic for historical rows. Undo must also suppress course completion when an earlier tick reopens the course. Void skips unsent receipt attempts. No automatic message for void, absence, cancellation or rescheduling.

In `apps/worker/src/receipts/jobs.ts` have only the winning publication collect a send for an existing eligible paid row. Publish after the ready transaction, independently of rendering error handling. A failed PDF must be visible and cannot become a text-only receipt. In `apps/worker/src/whatsapp/send.ts` use `apps/api/src/modules/owner/payments/download.ts` as the model for checking the derived original key, receipt identity, digest and immutable file version outside the transaction. Sign the exact S3 version for one hour just before dispatch. Use private local bytes or a synthetic attachment with the fake, never a public local URL. Never attach a VOID file, private notes or a report.

Acquire a conditional claim on a queued, eligible M7 row. Under the school lock recheck eligibility immediately before dispatch, after file preparation. Check the gate again on every attempt, including plan cutoff, archive, unchanged contact, current opt-out and guardian consent, account generation, correct approved Utility template, active tick or valid payment, and `sendAfter`. Defer early jobs without sending. If the gate fails, skip with an explicit reason. Record a dispatch marker, commit, call the adapter once, then finalize under a matching claim. Record the provider message ID on acceptance. Make both synchronous errors and signed delivery failures visible. Preserve each provider ID when another attempt is needed. Apply the recovery rules below. Extend `packages/integrations/src/push/fake.ts` and the worker's recipient checks for owner-only alerts, with no fee information in trainer paths.

**Step 6. Owners on web and mobile.** Extend the owner module with history, payment delivery summaries, failure count and idempotent resend. Check live role and plan on mutations, return 404 for missing or foreign IDs and reject foreign cursors. Only allow a deliberate retry of the latest confirmed failed M7 outbound student template. Lock and recheck the original event, receipt readiness, recipient, connection and consent. Preserve prior attempts and audit the new request. No manual recovery of an unknown delivery outcome by blind resend. Keep the strict M5 payment response valid for installed clients. A separate batched query by visible payment IDs gives the latest state without per-row calls. Return no private payloads, codes or signed links.

Before touching Expo APIs, verify the current major in `apps/app/package.json`, read `https://docs.expo.dev/versions/v58.0.0/` for major 58, `https://docs.expo.dev/llms.txt` and the matching Router, WebBrowser and Crypto pages. Add the SDK-compatible browser module using the approved installer. Add `apps/app/app/(owner)/settings/whatsapp.tsx`, link `settings/index.tsx`, and update `home.tsx`, `students/[id].tsx` and `apps/app/src/owner/payment-history.tsx`. Keep logic in `apps/app/src/api/hooks/whatsapp.ts` and `apps/app/src/owner/whatsapp/`. Web loads the Meta SDK only on explicit live action. Verify popup source and exact origin, correlate completion and code to the current attempt in either order, handle cancellation and clean up listeners. Native opens the configured web Settings URL without credentials, asks for a fresh web sign-in if needed and refreshes on return. Show the school before connecting. Restrict browser handoff to HTTPS outside local development. Keep a conspicuous simulation label in fake mode and never load Meta or open external billing links there.

Show connection, failed count and access to affected students on Home. In student history present dated outgoing events, status, readable skip or failure reason, latest resend and opt-out badge. Keep the current receipt controls independent. Use session-scoped query keys, cursor pagination, explicit retry with the same request UUID after a lost response, disabled pending and read-only writes, bounded foreground polling, offline feedback, refocus refresh and cache cleanup on logout. Provide empty, loading and actionable error states. Use India date and time formatting, English text, minimum 16 px body and 48 px targets. No color-only meaning. No messaging history, financial fields or owner controls in trainer responses or screens.

**Step 7. Acceptance and documentation.** Update `README.md`, `docs/ANDROID.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` and this plan with actual outcomes. Document live prerequisites, unverified provider details and remaining M8 work. Run both walkthroughs separately. Review tracked and new files against every root Code Review Rule. Verify lockfile, migrations, audit coverage, trainer responses, secret handling and replay safety. Commit and push each finished step to the existing branch.

## Concrete Steps

Run from `/Users/sujal/coding/project/driving-school-kit`. Use a fresh shell for each disposable run. Stop on error. Confirm the existing branch, Node v26.14.0, pnpm 9.15.9, healthy Postgres and Redis and the test target line below. Keep credentials out of output.

```sh
git status -sb
docker compose ps
export PATH="$HOME/.npm/_npx/b9377cdc96dc80f0/node_modules/.bin:$PATH"
export WHATSAPP_DRIVER=fake PUSH_DRIVER=fake STORAGE_DRIVER=local
node -v
pnpm -v
node --env-file=.env --input-type=module - <<'JS'
const roles = {TEST_DATABASE_URL:"app_user",TEST_DATABASE_ADMIN_URL:"app_admin",TEST_DATABASE_MIGRATE_URL:"app_owner"}
for (const key of [...Object.keys(roles), "REDIS_URL"]) {
  const u = new URL(process.env[key])
  if (!["localhost","127.0.0.1","[::1]"].includes(u.hostname) || u.search || u.hash ||
      (key === "REDIS_URL" ? u.protocol !== "redis:" || u.port !== "63799" || !["","/"].includes(u.pathname) :
       u.protocol !== "postgres:" || u.port !== "54329" || u.pathname !== "/driving_school_test" || u.username !== roles[key])) throw Error(key)
}
console.log("Local test targets verified")
JS
pnpm verify
```

After approval execute the following groups in step order. Run database-dependent suites sequentially. Expect the focused cases below to pass after implementation and all six workspaces to pass `pnpm verify` at each step. Record IST timestamps, changed paths, results and any decisions or surprises after every step. Append a dated explanation at the bottom for any change of direction.

```sh
# Step 1
pnpm --filter @ds/shared test
pnpm --filter @ds/integrations test
pnpm verify
```

For Step 2 create a fresh pair before changing the schema. Reuse these setup instructions with new instances and private directories for clean migration, web and Android independently. Never adopt an existing container. Repeat the two readiness probes after initialization until they report `1` and `PONG`. The helper checks both returned IDs and loopback mappings, points the child process at disposable development and shadow databases, and enforces fake WhatsApp and push plus local storage.

```sh
umask 077
m7_private=$(mktemp -d)
m4_files="$m7_private/storage"
mkdir -m 700 "$m4_files"
m4_pg=$(docker run --rm -d -p 127.0.0.1:54339:5432 --tmpfs /var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
m4_redis=$(docker run --rm -d -p 127.0.0.1:63809:6379 redis:7-alpine)
docker exec "$m4_pg" psql -U postgres -d driving_school -Atc 'SELECT 1'
docker exec "$m4_redis" redis-cli ping
source scripts/m4-disposable.sh
m4_disposable db:migrate
m4_disposable db:seed > "$m7_private/demo"
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
```

Expect two schools each with three payments, one void, four snapshots and counters 1/2. Preserve this pair through the M6 upgrade. Use the following only on the first pair, after editing the schema. Read, extend and re-read the new migration before applying. Verify the same financial inspection after migration and reseed. Then stop this pair and repeat the setup from scratch, expecting eight migrations on an empty database. Never reset the development database on 54329. Use a clean deploy and seed on a new empty instance as proof of a clean install.

```sh
m4_disposable db:migration:new -- --name m7_whatsapp
cat packages/db/prisma/migrations/*_m7_whatsapp/migration.sql
# Review and add the hand-written SQL, then review the full result again
cat packages/db/prisma/migrations/*_m7_whatsapp/migration.sql
pnpm db:generate
m4_disposable db:migrate
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
m4_disposable db:seed > "$m7_private/reseed"
m4_disposable --filter @ds/db exec tsx seed/m5.ts inspect-demo
# Recheck the local test targets above before the test deployment
pnpm db:migrate -- --test
pnpm --filter @ds/db test test/rls.test.ts test/schema-guard.test.ts test/whatsapp.test.ts
pnpm verify
```

```sh
# Step 3, first run the callback test before registering the routes
pnpm --filter @ds/api test src/webhooks/whatsapp.test.ts
pnpm --filter @ds/worker test src/whatsapp
pnpm verify
# Step 4
pnpm --filter @ds/api test src/modules/owner/whatsapp src/modules/owner/guards.test.ts
pnpm --filter @ds/worker test src/whatsapp src/heartbeat.test.ts
pnpm verify
# Step 5
pnpm --filter @ds/api test src/modules/ticks src/modules/owner
pnpm --filter @ds/worker test
pnpm --filter @ds/integrations test
pnpm verify
# Step 6, after reading the matching Expo documentation
(cd apps/app && npx expo install expo-web-browser)
pnpm --filter @ds/api test src/modules/owner
pnpm --filter @ds/app test
pnpm build
pnpm verify
# Step 7, following both walkthroughs
pnpm install --frozen-lockfile
pnpm build
pnpm verify
git diff --check
git status -sb
```

Expect six builds including a web export. Check new files separately since ordinary diffs omit them. Commit and push finished steps to `m7-whatsapp` only. Do not create a pull request or merge.

## Validation and Acceptance

Begin Step 3 with `rejects a bad signature before parsing or storage` in `apps/api/src/webhooks/whatsapp.test.ts`. Before route registration, inject a JSON POST with a wrong signature to `/v1/webhooks/whatsapp` and no app headers. Expect the test for 401 to fail against the missing route. After registration the identical request must return 401 with zero changes to either school's callback, message and audit counts and zero published jobs. Use `buildApp().inject()`, synthetic keys, actual PostgreSQL in `driving_school_test` as `app_user`, injected clocks and fake providers. Mock only external boundaries. Add the following named tests in the matching package suites.

| Test | Observable result |
| --- | --- |
| `keeps five Utility templates and checks every gate` | Assert ordered body components, exactly two document headers, version and language, Indian amounts and dates. Cover all consent combinations, missing guardian details, 18th birthday at admission, opt-out precedence, expiry at Kolkata midnight, suspended, disconnected, connecting and action needed. Receipt rendering survives every skip. |
| `isolates callbacks and protects owner routes` | With no school, zero visible tenant rows. Two schools cannot read or alter each other's rows or insert foreign keys. Verify exact policies, lookup privileges, restored settings and unknown phone IDs. For every owner route test successful access, missing session 401, trainer/admin 403, outdated app 426, invalid or injected school field 400, foreign IDs and cursors 404 and applicable conflicts. Keep reads available while read-only. Verify all trainer projections remain fee-free. |
| `verifies the original bytes and durably accepts mixed batches` | Good challenge echoes plain text. Bad token never echoes. Valid signature accepted, missing, duplicate, malformed, altered whitespace or wrong signature rejected. Reject oversized input. Verify correct per-school split, ignored unknown accounts, storage failure, partial replay, duplicate events, slow Redis and no version/auth bypass elsewhere. |
| `honors STOP and rotates business identities` | Test STOP, spaced mixed-case UNSUBSCRIBE and बंद, near misses, duplicate events, phone-only and BSUID-only input, changed user ID, conflicting identities and the same contact at two schools. No second opt-out audit, no history leak and no sends during a pending opt-out. A phone edit clears the old identity, preserves opt-out and cannot redirect queued work. |
| `binds signup and activates only after three checks` | Exercise cancellation, replay, wrong origin/session, tampered ciphertext, wrong WABA, conflicting assignments, expired code, resuming each stage, coexistence versus new number, unavailable billing, unapproved templates, challenge expiry, wrong sender, duplicate match, delivered confirmation and old-generation callbacks. Stub HTTP and inspect sanitized requests including creation of both document templates. No real SDK load or network in tests. |
| `records one notification on a health transition` | Verify the UTC hourly scheduler, renewals, lost scheduler recovery, number faults, quality changes, template rejection, pause or disable, revoked token, correction and one owner alert per transition. Repeated checks cannot activate an incomplete account. Test fake push source, role and read-only restrictions. |
| `dispatches only eligible new events after commit` | Race identical admission, payment and tick requests. Verify exact row, job and fake call counts, deferral through 59,999 ms, both last-lesson messages at 60,000 ms, regular, earlier and final undo, no event on absence or reschedule, no publication after rollback. Assert no dispatch, sweep or resend of queued historical markers, including after reconnect. Preserve M5 numbering, overpayment, void and FY tests. |
| `attaches only the verified original` | Simulate delayed, failed and competing renders, wrong digest, wrong school or version, replaced logo, void before or during preparation, revoked consent, archive, local fake and mocked S3. Check the exact version and 3,600 second signature. Neither void nor report can be attached. Both original and VOID remain downloadable. |
| `recovers lost jobs without repeating ambiguous sends` | Simulate competing workers, lost Redis, retry delays, retained failures, expired claims before and after dispatch, crash after acceptance, callback before persistence and late read after failure. A stale worker cannot finalize another claim. Preserve provider IDs and monotonic progress. Verify three bounded attempts on confirmed retryable errors, one final alert and a deliberate resend with a new ID. |
| `shows current history and allows one eligible resend` | Assert cursor stability, account switch, empty, offline and read-only states, latest receipt attempt, double tap, lost response, conflicting replay, hidden skipped/legacy resend, same-school permissions, guarded web popup, native browser return, cleanup after logout and no credential-bearing URLs. |

Call worker handlers directly with fakes. Extend `apps/worker/src/heartbeat.test.ts` for Redis-backed scheduler wiring. Check existing DB constraints and all regression suites. Keep simulated Meta responses distinct from evidence of provider acceptance.

**Walkthrough setup.** On each fresh disposable pair after the above setup, use a moving clock so the Undo deadline elapses. Create a local-only helper `apps/worker/src/whatsapp/demo.ts` for deterministic fake events. Require development mode, fake drivers, local storage, loopback 54339 / 63809 and the precise demo school. Resolve seeded data internally. Use synthetic signing material shared only by this run, post through the real local webhook endpoint and print sanitized status and counts only. No production simulation routes. Keep both demo credentials and logs private.

```sh
export CLOCK_OVERRIDE=""
export META_APP_SECRET="$(openssl rand -hex 32)"
export META_WEBHOOK_VERIFY_TOKEN="$(openssl rand -hex 32)"
m4_disposable --filter @ds/api dev > "$m7_private/api.log" 2>&1 &
m4_disposable --filter @ds/worker dev > "$m7_private/worker.log" 2>&1 &
jobs -l
curl -fsS http://127.0.0.1:4104/health
```

Wait for `{"status":"ok"}`. Start `scripts/android-emulator.sh metro 4104 8084` in its own persistent shell. Keep the browser and Android checks separate. Use the private seed output for the initial demo password. Never show credentials, raw signup codes or phone numbers in captures.

**Web.** Open a private session at http://localhost:8084 as `owner1@example.test`. In Deccan, tick an eligible lesson for Diya Demo via owner override before connecting. Expect Skipped with the connection reason. In Settings choose WhatsApp and run simulated signup. Inspect five approved templates, simulated billing and a pending owner test. Start the test and simulate the incoming challenge and confirmation. Use the commands below one at a time at the indicated points, always in the isolated shell.

```sh
# Simulate completion of the pending owner test
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts confirm
# After an Aarav Demo lesson reaches Sent, simulate its delivery and read
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts read
# After a new cash receipt reaches Sent, simulate a definitive delivery failure
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts fail
# After resend, simulate an inbound STOP from Aarav and check processing
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts stop
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts inspect
```

Expect Connected without releasing Diya's skipped row. For Aarav Demo tick once, undo and verify Skipped. Tick again, wait 60 seconds, refresh and verify one Sent then Read. Record a synthetic ₹100 cash payment, expect a downloadable original PDF, then a failed message after the failure fixture. Tap Resend twice and verify only one new attempt, same receipt number and no new payment. After STOP, refresh the profile, expect Opted out and a skipped next tick. Verify Tara Demo cannot receive a template without guardian consent using a synthetic payment. Sign out, switch to `owner2@example.test` and verify Konkan has neither the connection nor Deccan history. Check a trainer can tick and undo but cannot access Settings, history or money. Use the seeded first Deccan trainer login from `packages/db/seed/demo.ts` (`demoPhone(1, 10)`) and change the temporary password privately.

**DrivingSchoolTest.** Start with a new pair and seed. Follow `docs/ANDROID.md`. Run `scripts/android-emulator.sh run` in a persistent session, verify `scripts/android-emulator.sh status` reports DrivingSchoolTest at emulator-5580, then use `scripts/android-emulator.sh open 4104 8084`. Every Android command goes through that helper. Never enumerate devices, select USB, change another forward, use Expo's Android launcher or access a personal device. As the demo owner verify the browser handoff, safe sign-in and refresh after return. If no compatible browser exists on this emulator, verify the fallback and separately exercise the web step on localhost, recording the missing handoff. Repeat the delivery, resend and opt-out walkthrough with the fresh data. Inspect small-screen labels and touch targets. Sign out. No physical-device testing without fresh explicit authorization for necessary final acceptance.

**Separate live acceptance.** Run it only on the owner's Mac. Each external action needs the owner's authorization: the tunnel, connecting the number, creating the templates, the payment method and real messages to the owner's own phone. A second Indian SIM that is not on WhatsApp connects as a new number (see Decision Log). Never use the demo schools, whose students are opted in with valid-looking numbers. Do not bypass the gate. Capture no secrets, codes, phone numbers or Meta IDs.

In Meta the owner uses the company's business portfolio. They create an app with the use case **Connect with customers through WhatsApp**, accept the Tech Provider terms and create a WhatsApp Embedded Signup configuration under Facebook Login for Business. They put the app ID, app secret and configuration ID in `.env.meta`, which git ignores. That file also sets `WHATSAPP_DRIVER=meta`, the live container addresses, an empty `CLOCK_OVERRIDE`, local storage and fake push. Loaded before `.env`, its values win. The app stays unpublished until the number is connected (see Surprises).

Before anyone buys a SIM or adds a payment method, the owner opens the popup from **Embedded Signup Builder** in Meta's App Dashboard, checks that it reaches the screen that asks for a number, and closes it there. If Meta refuses, business verification and App Review come before this test.

One HTTPS address serves the whole test. `.data/live/gateway.mjs`, which git ignores, serves a built copy of the web app and forwards only `/v1/auth/`, `/v1/owner/` and `/v1/webhooks/whatsapp` to the API. Admin, trainer and health paths answer 404. Never expose the Expo dev server.

```sh
# Once: isolated loopback containers with persistent volumes, then the schema and the school
docker run -d --name ds-live-postgres -p 127.0.0.1:54349:5432 -v ds-live-postgres:/var/lib/postgresql/data \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine
docker run -d --name ds-live-redis -p 127.0.0.1:63819:6379 -v ds-live-redis:/data redis:7-alpine redis-server --appendonly yes
pnpm exec dotenv -e .env.meta -e .env -- pnpm db:migrate
mkdir -p -m 700 .data/live
pnpm exec dotenv -e .env.meta -e .env -- pnpm --filter @ds/db exec tsx seed/live.ts create > .data/live/owner.json
# Each session: the containers, the tunnel, a web copy for its address, the API and worker, and the gateway
docker start ds-live-postgres ds-live-redis
cloudflared tunnel --url http://localhost:8443
export LIVE_URL=https://example.trycloudflare.com   # the address that cloudflared printed
EXPO_PUBLIC_API_URL=$LIVE_URL pnpm --filter @ds/app exec expo export --platform web --clear --output-dir "$PWD/.data/live/web"
APP_URL=$LIVE_URL pnpm exec dotenv -e .env.meta -e .env -- turbo run dev --filter=@ds/api --filter=@ds/worker --ui=stream
node .data/live/gateway.mjs .data/live/web 8443 4000
# At any time: statuses and counts only
pnpm exec dotenv -e .env.meta -e .env -- pnpm --filter @ds/db exec tsx seed/live.ts inspect
```

Enter the tunnel address in the Meta app under Allowed domains and Valid OAuth redirect URIs. Set the webhook to the same address plus `/v1/webhooks/whatsapp`, with the verify token from `.env.meta`, and subscribe to the `messages` field. A quick tunnel gets a new address each time it starts, so the web copy and these settings change with it. Whether Meta accepts such an address is unconfirmed. Stop the tunnel after each session.

Open the tunnel address and sign in with `.data/live/owner.json`. In **Settings → WhatsApp**, choose **Use a new number that is not on WhatsApp**, enter a six-digit PIN and write it down. In the popup pick or create a portfolio other than the one that owns the app, enter the SIM's number, confirm it by SMS or call, and press the last button instead of closing the window. Then send one ordinary WhatsApp message to the number and look for it with `inspect`. If it doesn't arrive, publish the app and send another. Wait for five approved templates, which can take a day, and add a payment method in WhatsApp Manager. That first choice is permanent for the account. Meta doesn't document what `primary_funding_id` holds for prepaid UPI money, so prefer a card. Start the owner test and send the phrase from the owner's personal WhatsApp within ten minutes. The status must turn Connected. Then add a test student with the owner's personal number, an adult birth date and WhatsApp consent. Its welcome message is the first student message. Tick one lesson and expect the message on the phone about 60 seconds later, then Delivered and Read. Reply STOP last, because it is permanent: expect Opted out and a skipped next tick. A wrong signature sent to the tunnel must get 401 with nothing stored. Record no payments, because receipts need S3 with the Meta driver. Afterwards stop the tunnel and the app and record the result here.

The unconfirmed Meta facts in Outcomes come first, except coexistence, which waits for App Review. If the coexistence event has no phone number ID, the page says "Meta did not return a phone number", and the server will have to look the number up. Track App Review recording and submission separately. A local walkthrough cannot establish live delivery.

## Idempotence and Recovery

Use a stable school-scoped request UUID and compare the intent on replay. Return the prior result on an exact repeat and 409 for changed input. No business side effects on replay. Give each provider attempt a distinct local row linked to the first attempt, preserve provider IDs and enforce one successor per attempt. Reconcile signed statuses for the specific attempt. Delivered or read evidence suppresses later unsent retries for the same logical event. A later failure cannot downgrade a read receipt. Never forward old queued messages to a new number, student identity, school, template or sender. Keep any former business identity from matching a different WABA.

Use stable IDs in BullMQ without colons. Perform recovery on startup and every minute. Run each scan independently, restore missing schedulers after Redis loss, and re-enqueue missing eligible work older than two minutes. Leave delayed or live claims alone. Before handling a retained failure compare job name, school, record ID, state and claim. Use three attempts with exponential backoff starting at 30 seconds for retryable work per `apps/worker/AGENTS.md`, sharing one budget across provider and queue retries. Do not multiply retry loops. Retain exhausted jobs for review, mark only the matching attempt failed and record one audit plus owner-only fake push. A nonretryable provider rejection may fail immediately. A crash before dispatch permits claim reclamation. A timeout or lost acknowledgement after possible dispatch is uncertain. Flag for reconciliation against verified callbacks, suppress blind automatic retries and surface to the owner. No claim of exactly-once network delivery. Recheck STOP, void and other changes immediately before issuing a request. A message already submitted cannot be recalled.

Deploy the additive migration only after review. If rehearsal fails, discard only that run's throwaway pair. Roll back application behavior by pausing new sends and connection attempts, retaining verified callback and STOP processing, preserving queued history and reverting the affected application version. Correct schema problems through a reviewed forward migration. Do not edit applied SQL, delete receipt history, reset normal databases or change volumes. Never switch a pending fake attempt into a live send.

After each walkthrough sign out, run `scripts/android-emulator.sh stop` only for the test emulator, stop Metro and use `jobs -l`, `fg %N` and Ctrl-C for each observed demo job. Verify the mappings again before stopping just the two containers from this run. Remove only the private files created for it once evidence is sanitized.

```sh
docker port "$m4_pg" 5432/tcp | grep -qx '127.0.0.1:54339' &&
  docker port "$m4_redis" 6379/tcp | grep -qx '127.0.0.1:63809' &&
  docker stop "$m4_pg" "$m4_redis"
unset CLOCK_OVERRIDE META_APP_SECRET META_WEBHOOK_VERIFY_TOKEN
```

## Artifacts and Notes

At `75779e9` on 24 Dec 2026, all three test URLs were local `driving_school_test` with expected roles. Docker reported Postgres and Redis healthy. Biome checked 286 files, all six typechecks succeeded and all six uncached test tasks passed. The repeat run passed 21 shared, 13 integrations, 49 app, 76 DB, 80 API and 51 worker tests. These are baseline results. Add the first failing and passing assertion, migration evidence, suite totals, walkthrough results and limitations here as implementation proceeds.

Step 2 rehearsals on 25 Dec 2026. Upgrade: the seven M6 migrations and seed, plus one disconnected account and six message rows typed `m4_tick`, `m5_payment` and `m5_admission`. After the eighth migration the fingerprint of those rows was unchanged, none had a new column set, and `inspect-demo` reported "each with three payments, one void, four snapshots and counters 1/2" before and after a second seed. Clean install: eight migrations, 23 tables and the same inspection result. The database suite grew from 76 to 84 tests.

Web walkthrough on 25 Dec 2026, 02:11 to 02:21 IST, in Chromium with a moving clock, two demo schools and the fake drivers. No request left the machine.

- A signed-out visit to `/settings/whatsapp` led to the login page and back.
- Diya's lesson before connecting: "Not sent · WhatsApp was not connected". It stayed so after connecting.
- Simulated sign-up: five approved templates, billing confirmed, owner test to do. After the signed phrase and delivery the page turned Connected by itself and stopped polling.
- Aarav's lesson: undone once and skipped. The next one still waited at 55 seconds, was sent after 60 and then turned Read.
- A ₹100 receipt was sent after its PDF was ready. The PDF downloaded. After a simulated failure a double tap on Resend made one request and one new attempt, with the same receipt number and no new payment. A second failure appeared once on Home and was resent from there.
- STOP: the profile shows Opted out, the waiting lesson message and the next one were skipped, and no Resend is offered.
- Tara, a minor without guardian consent: skipped with that reason. Her receipt still downloads.
- Konkan's owner saw no connection, history or page of Deccan, also after switching accounts in one browser. A trainer could tick and undo, was turned away from every owner page and saw no money or message detail.
- At 360 px: text at least 16 px, controls at least 48 px high, nothing wider than the screen.
- Offline: buttons off, and nothing was sent on reconnecting.
- API and worker logs and the audit log held no phone number, phrase or secret. All used payloads were erased. Each failure raised one owner alert.

Android walkthrough on 25 Dec 2026, 09:50 to 10:33 IST, on DrivingSchoolTest (Android 15 AOSP, 1080 × 2400 at 400 dpi) in Expo Go 58.0.7 at `307877c`. A fresh pair took eight migrations and the demo seed, and `inspect-demo` gave the expected result. Run files stayed in a private 0700 directory. The API and worker ran with a new synthetic app secret and verify token, an empty `CLOCK_OVERRIDE` and the fake drivers. The fake drivers handled every WhatsApp message and push, so none went to Meta, Expo's push service or a phone. `run` and `metro 4104 8084` ran in persistent sessions, and `status` confirmed DrivingSchoolTest at emulator-5580 before `open 4104 8084`. Every Android command went through the helper, and the personal phone was left alone.

- Signed in to the app as `owner1@example.test`. Home and WhatsApp settings showed the Simulation label.
- Diya's lesson before connecting: "Not sent · WhatsApp was not connected". It stayed so after connecting.
- **Continue in browser** opened the image's only browser at exactly `http://localhost:8084/settings/whatsapp`. Signing in there continued to WhatsApp settings. Both choices fit the 432 dp width, and the longer one wrapped onto two lines. Simulated sign-up showed Connecting, five approved templates, confirmed billing and the owner test to do.
- Back in the app through Recents, the screen showed Connecting within about a second, without tapping **Refresh status**. **Start test** in the app showed the phrase with a ten-minute deadline. At the first check, about three seconds after `confirm`, the screen already showed Connected.
- Aarav's lesson: undone after 17 seconds and shown as "Not sent · the lesson was undone". The next one was still queued at 47 seconds and was sent when checked at about 68 seconds. The profile showed one Sent, then Read within about four seconds of `read`, without leaving the screen.
- A ₹100 cash payment became receipt `DECCAN/2026-27/0003` and showed "WhatsApp · Sent" within about three seconds. **Share original PDF** showed one PDF in the chooser, which was closed without a target. After `fail` the payment showed the failure and **Resend payment receipt**. Two taps at once left one resend in the audit log and one new attempt under the same receipt number, and the school still had four payments. The API does not log requests, so how many requests the taps sent is unknown. A second failure appeared once on Home as "1 message needs attention" and was resent from there.
- STOP: the profile showed "WhatsApp · Opted out" with the date, and the next lesson was "Not sent · the student sent STOP". A late failure of the last receipt then offered no Resend on the profile or Home.
- In UI hierarchy dumps of Home, Settings, WhatsApp settings in each state, Students, the profile, the payment form, Payments and the checklist, every clickable app control fully on screen was at least 120 px high and wide. That is 48 dp (density-independent pixels) at 400 dpi. None was wider than the screen. UIAutomator could not read the screen while the Undo bar counted down, so its button was measured on a screenshot: 174 × 120 px. The second-lesson prompt was not measured. A search of the app's styles found no font size below 16.
- The final `inspect` reported connected, owner test passed, one opt-out, four payments (three seeded and the new one), three receipt attempts failed by the fixture, and lesson rows skipped for no connection, undo and STOP, plus one read.
- Signing out in the app left the emulator's browser signed in to the web app, so it was signed out there separately. A search of the API and worker logs and of the 28 audit rows written from 09:54 found no +91 or bare 10-digit number, owner-test phrase, demo password, app secret or verify token. The emulator, Metro, API, worker and both containers were stopped and the private files deleted.
- Not repeated on Android: STOP cancelling a waiting message (see Surprises), Tara's consent, Konkan's isolation, the trainer's limits and offline mode. The web walkthrough covers them.

Sample proposed disconnected response, without credentials or a recipient.

```json
{"schoolName":"Deccan Demo Driving School","status":"disconnected","reason":null,"displayName":null,"displayPhone":null,"quality":null,"lastCheckedAt":null,"templates":[],"billing":"unknown","test":"pending","testReason":null,"failedCount":0,"readOnly":false,"driver":"fake","webUrl":"http://localhost:8084/settings/whatsapp"}
```

## Interfaces and Dependencies

Proposed private, no-store application routes under `/v1/owner`, all with `permissions.manageWhatsApp = ["owner"]`, live sessions and `X-App-Version`. Use shared strict Zod schemas, empty query/body where applicable, UUID identifiers, ISO UTC timestamps, 25-row cursor pages with a maximum of 100. The browser completes signup only under the owner web session. The API derives school and owner from that session. No school field in input.

| Method and path | Input and response |
| --- | --- |
| GET `/whatsapp` | 200 `whatsappStateSchema` with display, checklist, simulation flag, read-only status and failure count. |
| POST `/whatsapp/signup` | `requestIdSchema` → 201 `signupAttemptSchema` or 200 replay. Includes only public SDK configuration and attempt state. |
| POST `/whatsapp/connect` | `connectSchema` → 202 `acceptedSchema` or 200 replay. No secret in response. |
| POST `/whatsapp/test` | `requestIdSchema` → 201 `challengeSchema` or 200 replay. A short-lived phrase limited to this owner and assignment. |
| GET `/students/:id/messages` | `ownerIdSchema`, `listSchema` → 200 `messagePageSchema`. Outbound history only. |
| GET `/whatsapp/failures` | `listSchema` → 200 `messagePageSchema` for unresolved failures. |
| GET `/whatsapp/receipts` | `receiptStatusQuerySchema`, 1–100 comma-separated unique payment UUIDs → 200 `receiptStatusesSchema`. |
| POST `/messages/:id/resend` | `ownerIdSchema`, `requestIdSchema` → 202 `acceptedSchema` or 200 replay. |

Public `GET /v1/webhooks/whatsapp` validates `hub.mode`, `hub.verify_token` and `hub.challenge` and returns 200 with the original challenge or 403. Public `POST /v1/webhooks/whatsapp` takes raw JSON and `X-Hub-Signature-256`. Return 200 for accepted or already processed events, 401 for missing or invalid signature, 400 for malformed signed data, 413 for excess size and 503 if persistence fails. Use the standard API error envelope. Reuse `INVALID_INPUT`, `NOT_FOUND`, `FORBIDDEN`, `REQUEST_CONFLICT`, `SCHOOL_READ_ONLY` and `SERVICE_UNAVAILABLE`. Add `WHATSAPP_SIGNATURE_INVALID` (401), `WHATSAPP_SIGNUP_EXPIRED` (409) and `MESSAGE_NOT_RESENDABLE` (409) in `packages/shared/src/errors.ts`.

| Logical template | Ordered body parameters | Header |
| --- | --- | --- |
| `admission_receipt` | student, amount, mode, course, receipt_no, balance, slot_time, start_date, trainer | original PDF |
| `admission_welcome` | student, course, slot_time, start_date, trainer, balance | none |
| `payment_receipt` | student, amount, mode, receipt_no, paid, fee, balance | original PDF |
| `lesson_completed` | student, done, total, lesson_title, remaining | none |
| `course_completed` | student, total, fee_status | none |

Use the wording in Architecture “WhatsApp design”, version 1 and language `en`. Persist version separately. Use a new provider name with a version suffix for future revisions. The shared and server interfaces below specify the main types. Reuse `Tx`, `Actor`, `SessionIdentity`, `Student`, `Queue` and TanStack Query types from their current packages. `UUID` is a validated string.

```ts
type UUID = string
type RequestId = { clientRequestId: UUID }
type Accepted = { id: UUID }
type SignupAttempt = { attemptId: UUID; state: string; expiresAt: string; appId: string; configId: string; graphVersion: string }
type Connect = { attemptId: UUID; state: string; code: string; wabaId: string; phoneNumberId: string } &
  ({ mode: "coexistence" } | { mode: "new"; pin: string })
type Challenge = { id: UUID; phrase: string; expiresAt: string }
type TemplateName = "admission_receipt" | "admission_welcome" | "payment_receipt" | "lesson_completed" | "course_completed"
type Template = { name: TemplateName; language: string; version: number; status: "pending" | "approved" | "rejected" | "paused" | "disabled"; reason: string | null }
type WhatsappState = {
  schoolName: string
  status: "disconnected" | "connecting" | "connected" | "action_needed"
  reason: string | null; displayName: string | null; displayPhone: string | null
  quality: string | null; lastCheckedAt: string | null; templates: Template[]
  billing: "unknown" | "missing" | "confirmed"; test: "pending" | "sent" | "passed" | "failed"; testReason: string | null
  failedCount: number; readOnly: boolean; driver: "fake" | "meta"; webUrl: string
}
type MessageView = {
  id: UUID; studentId: UUID; studentName?: string; createdAt: string; template: TemplateName
  status: "queued" | "skipped" | "sent" | "delivered" | "read" | "failed" | "uncertain" | "historical"
  reason: string | null; paymentId: UUID | null; canResend: boolean
}
type MessagePage = { items: MessageView[]; nextCursor: UUID | null }
type ReceiptStatuses = { items: { paymentId: UUID; message: MessageView | null }[] }
type Consent = Pick<Student, "dob" | "whatsappOptIn" | "optedOutAt" | "guardianName" | "guardianPhoneE164" | "guardianConsentAt">
type WaJob = { schoolId: UUID } & ({ attemptId: UUID } | { callbackId: UUID } | { messageId: UUID } | { accountId: UUID })
type ProviderAccount = { token: string; wabaId: string; phoneNumberId: string }
type Health = Pick<WhatsappState, "quality" | "templates" | "billing"> & { numberReady: boolean }
type SendInput = { to: string; correlationId: UUID } & (
  { kind: "template"; name: TemplateName; version: number; values: string[]; documentUrl?: string } |
  { kind: "owner_confirmation" })
interface WhatsappDriver {
  exchange(code: string): Promise<string>
  verify(account: ProviderAccount): Promise<{ displayName: string; displayPhone: string; coexistence: boolean }>
  subscribe(account: ProviderAccount): Promise<void>
  register(account: ProviderAccount, pin: string): Promise<void>
  ensureTemplates(account: ProviderAccount): Promise<Template[]>
  health(account: ProviderAccount): Promise<Health>
  send(account: ProviderAccount, input: SendInput): Promise<{ waMessageId: string }>
}

skipReason(student: Consent, admission: Date, connected: boolean, writable: boolean): string | null
findSchoolForWhatsapp(phoneNumberId: string): Promise<UUID | null>
verifyWhatsappSignature(body: Uint8Array, header: string | string[] | undefined, secret: string | undefined): boolean
webhookBatches(input: unknown): { wabaId: string; phoneNumberId: string; events: CallbackEvent[] }[]
startSignup(tx: Tx, input: RequestId, session: SessionIdentity, whatsapp: WhatsappServer): Promise<{ created: boolean; result: SignupAttempt }>
connectWhatsapp(tx: Tx, input: Connect, session: SessionIdentity, whatsapp: WhatsappServer): Promise<{ created: boolean; result: Accepted }>
requestOwnerTest(tx: Tx, input: RequestId, session: SessionIdentity, whatsapp: WhatsappServer): Promise<{ created: boolean; result: Challenge }>
whatsappState(tx: Tx, who: Actor, whatsapp: WhatsappServer, webUrl: string): Promise<WhatsappState>
messageHistory(tx: Tx, studentId: UUID, query: PageQuery, who: Actor, whatsapp: WhatsappServer): Promise<MessagePage>
messageFailures(tx: Tx, query: PageQuery, who: Actor, whatsapp: WhatsappServer): Promise<MessagePage>
receiptStatuses(tx: Tx, paymentIds: UUID[], who: Actor, whatsapp: WhatsappServer): Promise<ReceiptStatuses>
resendMessage(tx: Tx, id: UUID, input: RequestId, who: Actor, whatsapp: WhatsappServer): Promise<{ created: boolean; result: Accepted }>
enqueueWhatsapp(tx: Tx, job: WaJob, sendAfter?: Date): void
processWhatsapp(job: WaJob, driver: WhatsappDriver, finalAttempt: boolean): Promise<WaJob[]> // jobs to add after commit
sweepWhatsapp(queue: Pick<Queue, "getJob" | "add">, driver: "fake" | "meta", at: Date): Promise<void>
useWhatsapp(testing?: boolean): UseQueryResult<WhatsappState>
useMessageHistory(studentId: UUID): UseInfiniteQueryResult<InfiniteData<MessagePage>>
useMessageFailures(enabled: boolean): UseInfiniteQueryResult<InfiniteData<MessagePage>>
useReceiptStatuses(paymentIds: UUID[]): UseQueryResult<Map<UUID, MessageView | null>>
useResendMessage(id: UUID): { resend(): void; disabled: boolean; error: string; unanswered: boolean }
useOwnerTest(): { challenge?: Challenge; start(): void; clear(): void; disabled: boolean; error: string }
openSignup(sdk: FacebookSdk, attempt: SignupAttempt, mode: "coexistence" | "new", signal: AbortSignal): Promise<SignupResult | null>
```

Define `Consent` structurally in shared code without importing the database package. Validate the four job variants separately on queue `whatsapp`. `whatsapp.connect` uses `attemptId`, `whatsapp.inbound` uses `callbackId`, `whatsapp.send` uses `messageId` and `whatsapp.health` uses `accountId`, all with `schoolId`. Keep delay and retry metadata in job options. Run the global health scheduler at `0 * * * *` UTC (30 minutes past the hour IST), page schools and enqueue only scoped IDs. Use the existing minute `outbox.sweep` scheduler.

**Proposed database changes.** Two new tenant tables bring the inventory to 23 including `schools`. Both have `id uuid` primary key, required `school_id uuid` referencing schools, `created_at timestamptz(6)`, unique `(school_id,id)`, indexed composite foreign keys, tenant policy using transaction-local `app.school_id` for reads and writes, platform policy and explicit grants per `packages/db/AGENTS.md`. Use Prisma camelCase names mapped to SQL snake_case. All timestamps use UTC `timestamptz(6)`.

`WhatsappAttempt` maps to `whatsapp_attempts`. Add `owner_id uuid`, `client_request_id uuid`, `kind text` (signup or test), `session_id uuid`, `generation_id uuid` (for tests), `state_hash text`, `expires_at`, `stage text`, `input_digest text`, `input_enc text`, `claim_id uuid`, `claimed_at`, `completed_at` and `error_code text`. Use a school/owner FK, unique school/request ID and indexes on stage/creation and expiry. Bind the initiating session and validate its identity before code acceptance. Keep only encrypted transient values needed for replay and erase them after use or expiry. Use keyed digests for secret-bearing input. Do not retain plaintext challenges in incoming records.

`WhatsappCallback` maps to `whatsapp_callbacks`. Add `account_id uuid`, `generation_id uuid`, `event_key text`, `kind text`, `payload_enc text`, `status text` (pending, processed or failed), `claim_id uuid`, `claimed_at`, `processed_at` and `error_code text`. Composite account FK, unique school/generation/event key and index on school/status/creation. Include event kind and status in dedupe keys so delivered and read on one message both apply. Add `public.whatsapp_find_school(text) RETURNS uuid` as described in Step 2. Ensure account and message changes made by this lookup are impossible.

Extend `whatsapp_accounts` with `generation_id uuid`, `driver text`, `billing_status text`, `test_passed_at` and `health_due_at`. Use the verified signup attempt as the generation. Bind test attempts to this generation. Store the verified business ID alongside the student identity as `students.wa_waba_id text`. Preserve old opt-outs across reconnect. Extend `messages` with nullable `generation_id uuid`, `recipient_digest text`, `template_version integer`, `attempt_no integer`, `retry_of_id uuid`, `client_request_id uuid`, `claim_id uuid`, `claimed_at`, `dispatch_started_at` and `uncertain_at`. Enforce composite references for generation and previous message, unique school/request and school/predecessor pairs, paired claim columns and indexes for recovery. Use only `m7_tick`, `m7_payment` and `m7_admission` for dispatchable student rows, plus a separate tightly checked `m7_owner_test` for the fixed reply. Leave older columns, statuses and historical keys intact. Extend `push_events_kind_check` with `message_failed` and `whatsapp_action_needed`.

**Dependencies and configuration.** Only proposed new production package is SDK-matched `expo-web-browser`, already approved. Use the Meta browser SDK only on the live web page. Reuse Node fetch and crypto, Zod, BullMQ, existing storage, Playwright, Expo Crypto and TanStack Query. Use existing `WHATSAPP_DRIVER`, `META_APP_ID`, `META_APP_SECRET`, `META_ES_CONFIG_ID`, `META_GRAPH_VERSION`, `META_WEBHOOK_VERIFY_TOKEN`, `DATA_ENCRYPTION_KEY`, `APP_URL`, `PUSH_DRIVER` and `STORAGE_DRIVER`. Forward only required server variables to each process. Supply the native handoff URL via `whatsappStateSchema.webUrl`, derived server-side from the validated `APP_URL` and the fixed `/settings/whatsapp` path, never a credential. If a new setting is necessary, document its exact name and safe placeholder in `.env.example` and this plan before use. No live secret is required for offline tests.

**Note, 2026-12-26.** The live test now connects a second SIM as a new number, through one HTTPS address. Meta's current pages rule out coexistence before App Review and a sign-up page without HTTPS.
