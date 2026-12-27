# Build guide: from an empty folder to pilot schools, with Codex

This guide is for **you** (the human). It tells you what to set up, what to paste into Codex, and what to check yourself before moving on. Codex also reads it, to know each milestone's scope.

**The loop for every milestone:**

1. Plan (Codex writes an ExecPlan).
2. You read it and approve.
3. Codex builds it.
4. Codex reviews its own diff.
5. You test it by hand.
6. You commit.

Never skip step 5.

---

## Part 1 · Week 1: start the slow things first

These run outside your control and can block launch. Start them **before** writing code.

| # | Task | Why | Lead time |
| --- | --- | --- | --- |
| 1 | Register the company (if not already), open a bank account, get a GST number if needed | Meta, Apple and Google verify a legal business | varies |
| 2 | Buy the domain; set up a business email (e.g. `support@yourbrand.in`) | Needed by every account below; verification emails go here | 1 day |
| 3 | Publish a simple website with a **Privacy Policy** and **Terms** (including a data-processing section for schools) | Meta App Review and both app stores require public policy URLs | 2–3 days (have a lawyer review the DPDP parts) |
| 4 | Request a **D-U-N-S number** for the company | Needed for organisation accounts at Google Play and Apple | up to ~30 days |
| 5 | Create a **Meta Business portfolio** → start **business verification** | First step to becoming a Tech Provider (see RESEARCH_NOTES §1.2) | days to weeks |
| 6 | Create a **Meta developer app** (type Business) and add the WhatsApp product. Note the test phone number Meta gives you | Lets M7 be developed against Meta's test number before App Review | 1 hour |
| 7 | **Google Play Console**: organisation account | Avoids the 12-tester/14-day rule for personal accounts | after D-U-N-S |
| 8 | **Apple Developer Program**: organisation | iOS release | after D-U-N-S |
| 9 | **Expo** account (free to start) | EAS builds and push | 10 min |
| 10 | **AWS** account; set the default region to ap-south-1 (Mumbai); turn on MFA and a billing alarm | Hosting in India | 1 hour |
| 11 | **GitHub** private repo; **Sentry** account | Code and error tracking | 30 min |
| 12 | Line up 2–3 **pilot schools**. Check that each uses the WhatsApp Business app and that the owner has a Facebook login | Coexistence onboarding needs both | ongoing |

**Meta App Review** (the step after business verification) needs a screencast of your product using WhatsApp. You'll record it after milestone M7.

---

## Part 2 · Set up your computer

1. **Node.js LTS** (via `nvm` or the installer), then `corepack enable` (this provides pnpm).
2. **Docker Desktop**, for Postgres and Redis.
3. **Git**, and a code editor (VS Code, or another).
4. **Codex**: install the Codex app or CLI (CLI: `npm i -g @openai/codex`) and sign in with your ChatGPT account. Use Codex **locally** for this project, because the milestones need Docker (Postgres). Codex cloud is useful later for small, isolated tasks and for PR reviews (see Appendix A).
5. **Expo plugin for Codex** (official): `codex plugin add expo@openai-curated`. It gives Codex Expo's own skills and documentation.
6. Use [DrivingSchoolTest](ANDROID.md) with Expo Go for routine Android testing. Keep web testing separate. Wherever this guide mentions a phone, use the emulator first. Reserve physical devices for necessary final acceptance with fresh explicit permission. Never inspect a connected personal phone automatically.
7. Android Studio is optional on the configured Mac. Xcode provides the iOS simulator.

---

## Part 3 · Create the repository with this kit

```bash
mkdir driving-school && cd driving-school
git init -b main
# copy everything from this kit into the folder (AGENTS.md, docs/, apps/, packages/, .agents/, .codex/, docker/, …)
test -e .env || sed "s|^DATA_ENCRYPTION_KEY=$|DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env.example > .env
docker compose up -d          # starts Postgres (:54329) and Redis (:63799)
git add -A && git commit -m "Project kit: architecture, AGENTS.md, plans, skills"
```

Then open the folder in Codex (`codex` in the terminal, or open it in the Codex app). When Codex asks whether to **trust** the project, say yes; otherwise it ignores `.codex/config.toml`. Check that Codex sees the instructions:

```text
Summarize the rules you will follow in this repo, which files you read, and the skills available. Don't change anything.
```

The answer should mention tenant isolation, `withSchool`, the outbox rule, ExecPlans and the three skills. If it doesn't, check that you started Codex from the repo root.

---

## Part 4 · How to work with Codex (read once)

- **One milestone = one fresh Codex thread.** The ExecPlan file carries the memory between threads, not the chat.
- **Plan first.** For the planning step, set reasoning effort to high (`/model` in the CLI). Normal effort is fine for implementing.
- **Read the plan properly** (10 minutes). Check its acceptance criteria against "You check" in the milestone below. Ask for changes in plain words.
- **Approvals.** The kit's `.codex/config.toml` lets Codex edit files in the repo and asks before anything riskier (network installs, commands outside the repo). Approve `pnpm install` / `npx expo install`; deny anything you don't understand.
- **Don't let Codex commit.** You commit after your own check. This keeps each milestone reviewable.
- **When Codex drifts** (ignores a rule, invents a dependency, changes the architecture), say so specifically. For example: "You queried `payments` outside `withSchool` in `apps/api/src/modules/fees/service.ts`. Fix it, and add a Code Review Rule test if one is missing."
- **Secrets:** Codex can read files in the repo, including `.env`. Keep only **development** credentials on your laptop, never production ones.
- **Parallel work:** keep to one thread at a time until M4. After that you can run a second thread for UI polish in a separate git worktree, but never two threads that both add migrations.
- **On GitHub:** push a branch per milestone and open a PR. If Codex code review is enabled for the repo, comment `@codex review` and it will check the `## Code Review Rules` in AGENTS.md.

### Prompts you reuse every milestone

**1 · Plan** (replace `M3` and the slug):

```text
Milestone M3 — read AGENTS.md, the M3 section of docs/BUILD_GUIDE.md, and the docs/ARCHITECTURE.md sections it lists.
Write the ExecPlan at docs/plans/M3-school-setup.md, following docs/PLANS.md exactly. Do not write code yet.
When done, give me a 10-line summary, the acceptance checks, and any questions where the architecture is unclear.
```

**2 · Build:**

```text
The plan docs/plans/M3-school-setup.md is approved [with these changes: …].
Implement it step by step. Keep Progress, Decision Log and Surprises up to date.
Run pnpm verify after every step. Do not commit. Finish with the Definition of done summary from AGENTS.md.
```

**3 · Self-review:**

```text
Review all uncommitted changes against "Code Review Rules" in AGENTS.md and against docs/ARCHITECTURE.md.
List findings as: severity (must-fix / should-fix / nit), file:line, problem, fix. Don't change code yet.
```

Then: "Fix the must-fix and should-fix items, run pnpm verify, and update the plan."

**4 · You check** (the list in each milestone), then commit:

```bash
git checkout -b m3-school-setup   # or work on the branch from the start
git add -A && git commit -m "M3: school setup"
git push -u origin m3-school-setup   # open a PR, let CI run, merge
```

---

## Part 5 · Milestones

Each milestone lists the **scope** (what Codex builds), the **architecture sections** to read, and **you check** (what you verify by hand before committing).

### M0 · Scaffold and tooling

**Scope**
- pnpm workspace + Turborepo, `tsconfig` base, Biome, Vitest, `.nvmrc`.
- Packages `@ds/api`, `@ds/worker`, `@ds/app`, `@ds/db`, `@ds/shared`, `@ds/integrations`, with build/test scripts.
- Root scripts: `dev`, `lint`, `typecheck`, `test`, `verify`, `db:*` (stubs until M1).
- `apps/api` with `GET /health` (checks Postgres and Redis).
- `apps/worker` that connects to Redis and runs a heartbeat job.
- `apps/app` created with the latest `create-expo-app` (Expo Router, web enabled), with a screen that calls `/health` and shows "API: ok".
- `@ds/shared/time` clock helper with a dev-only `CLOCK_OVERRIDE` env var, so you can test "tomorrow" by hand.
- Merge Expo's generated AGENTS.md as described in `apps/app/AGENTS.md`.
- The CI workflow in `.github/workflows/ci.yml` passes.

**Read:** System overview; DECISIONS ADR-001 to ADR-013.

**You check**
- `pnpm verify` is green.
- `pnpm dev`, then open the web URL Expo prints: you see "API: ok".
- Scan the QR code with your phone (on the same Wi-Fi, with `EXPO_PUBLIC_API_URL` set to your laptop's LAN IP): you see "API: ok".
- Push the branch, open a PR: CI is green.

### M1 · Database and tenant isolation

**Scope**
- Prisma setup (ADR-019): `prisma.config.ts`, the generator with a custom output, `@prisma/adapter-pg`, a `postinstall` generate.
- Every table in ARCHITECTURE "Data model" in `schema.prisma`, with composite relations and unique indexes.
- Hand-written SQL in the migrations for CHECK constraints, partial indexes, `btree_gist` + `no_trainer_overlap`, forced RLS and both policies.
- The `src/errors.ts` error mapper, and a schema-guard test that fails if any of those database objects go missing.
- `withSchool` / `withPlatform`; the SECURITY DEFINER login lookup.
- An idempotent seed (as in `packages/db/AGENTS.md`).
- Test helpers and factories.
- A table-driven RLS test covering **every** tenant table.

**Read:** Data model; Rules the schema enforces; `packages/db/AGENTS.md`; ADR-019.

**You check**
- `pnpm db:reset` runs cleanly twice in a row.
- The RLS test lists every tenant table and passes.
- In `psql` (`docker compose exec postgres psql -U app_user driving_school`), `select count(*) from students;` returns **0**, because no school is set.
- After `select set_config('app.school_id','<a school id from the seed>',false);` it returns that school's students only.

### M2 · Auth, roles, admin creates schools

**Scope**
- Login / refresh / logout / change-password; admin TOTP enrolment and verification.
- Rate limits; role guard; the `X-App-Version` check; the read-only guard for expired schools.
- App: login screen, role-based redirect, forced password change, secure token storage (native) and cookie (web).
- Admin (web): Schools list, create school + owner login, set plan and expiry, suspend.
- Audit rows for admin actions.

**Read:** Roles and permissions; Security (Auth); `apps/api/AGENTS.md` Auth.

**You check**
- As the admin on the web: set up TOTP with an authenticator app, then create "Test Motor School" and its owner.
- Log in as that owner on your phone: you land on the owner Home (empty).
- Six wrong passwords in a row give "Too many attempts".
- Set the school's expiry to yesterday: the owner can view but every save shows "read-only".

### M3 · School setup (owner)

**Scope**
- Settings: profile, logo upload, receipt prefix, working days, holidays.
- Courses with editable lesson lists (25 defaults).
- Trainers: add, edit, reset password, deactivate (blocked while they have active students).
- Students with DOB, guardian fields and consent, phone normalisation, archive vs delete.
- **Admission without payment** (student + enrollment + lesson copy + session generation) with `client_request_id`, and the free-slot endpoint for the slot picker.
- The session generator as a reusable function (flow D rules, holidays, cap, `needs_attention`).
- Owner Schedule screen (day/week).

**Read:** Flows A (without payment and messages), D, L; Screens → Owner 2–6, 8.

**You check**
- Create a course, a trainer "Suresh" and admit "Ravi" daily at 7:00 AM: the Schedule shows 7 working days of sessions.
- Admit a second student with Suresh: 7:00 AM is not offered.
- Add a holiday on one of Ravi's dates: that session disappears and another is added at the end.
- Admit a 17-year-old: guardian fields are required.
- Tap Save twice quickly: only one student is created.

### M4 · Trainer app and the daily schedule

**Scope**
- The nightly `schedule.generate` job and on-demand regeneration.
- Trainer screens: Today, Checklist (tick, 60 s undo, last-lesson undo), Absent, Reschedule (call, then move / cancel / change daily time), My students.
- Owner Home "needs attention" list.
- Message rows for `lesson_completed` / `course_completed` are created with `send_after` (sending comes in M7).
- Push events are recorded through the fake driver (real push in M8).

**Read:** Flows D, E, F, G; Screens → Trainer; `apps/worker/AGENTS.md`.

**You check**
- Sign in as Suresh on DrivingSchoolTest. Today shows Ravi at 7:00 AM. Tick lesson 1, then Undo, and it's unticked. Tick again.
- Set `CLOCK_OVERRIDE` to tomorrow and restart: Today shows Ravi again. Mark him Absent: he is still on "Lesson 1 of 25".
- Move tomorrow's class to 5:00 PM: the owner's Schedule shows it moved, and the confirmation said no message is sent.
- Set Ravi's course to 3 lessons in the seed, tick all 3, then Undo the last: the enrollment is active again and the sessions are back.
- As a trainer, the API response for Today contains no fee fields (check the network tab).

### M5 · Money and receipts

**Scope**
- Payments (receipt numbers per FY, balance, over-payment refusal, `client_request_id`); admission with a first payment.
- The `receipt.render` worker (Playwright, Noto fonts, amount in words in lakh/crore).
- Storage driver (local / S3); download and share.
- Void (new VOID file, original untouched).
- The outbox sweeper.
- Owner Home collection tiles.

**Read:** Flows A, B, C; Rules (balance, receipt numbers); ADR-015.

**You check**
- Record ₹2,000 cash for Ravi: the receipt `TMS/2026-27/0001` opens and shows "Rupees Two Thousand Only", the balance and the logo.
- Record a payment larger than the balance: it is refused with a clear message.
- Void it: a VOID copy appears, the original PDF is unchanged (same sha256), and the balance goes back up.
- Turn on airplane mode, tap Save, then turn it off and retry: one payment only.
- In tests: 20 concurrent payments give receipt numbers 1–20 with no gaps, and a payment dated 31 Mar vs 1 Apr goes into the correct FY.

### M6 · Fee collection reports

**Scope**
- Monthly / quarterly / yearly endpoints and screen (FY quarters).
- Voided receipts shown separately.
- `report.export` job: Excel (Summary + Receipts sheets) and PDF; signed URL; share sheet.

**Read:** Flow K; Screens → Owner 7.

**You check**
- Totals match the seed data's payments (do one month by hand).
- Quarter Q4 shows Jan–Mar.
- The Excel file opens in Excel or Google Sheets with correct ₹ totals.
- Exporting on your phone opens the share sheet, and you can send the file to yourself on WhatsApp.

### M7 · WhatsApp

**Before you start:** Meta developer app with the WhatsApp product, its test number, and your own phone added as a test recipient. Put the app ID, secret, Embedded Signup configuration ID and webhook verify token in your local `.env`. Expose the API with a tunnel (e.g. `cloudflared tunnel --url http://localhost:4000`) and set the webhook URL in the Meta app.

**Scope**
- `@ds/integrations/whatsapp` (Meta driver + fake).
- Template definitions in code (5).
- Owner Settings → WhatsApp: the web page with Embedded Signup (coexistence option), the `whatsapp.connect` job (token exchange, subscribe, register, create templates), and the connection checklist.
- `whatsapp.send` with the sending gate; webhooks (signature, statuses, inbound, STOP, BSUID, `user_changed_user_id`).
- Resend; message history on the student profile.
- The `whatsapp.health` job.

**Read:** Flows H, I; WhatsApp design; `apps/api/AGENTS.md` WhatsApp webhook; RESEARCH_NOTES §1.

**You check**
- With `WHATSAPP_DRIVER=fake`, the full test suite passes offline.
- With the Meta driver and the test number: tick a lesson for a student whose phone is yours, and the WhatsApp message arrives about 60 s later.
- Reply "STOP": the student shows "Opted out", and the next tick creates a `skipped` row.
- A request with a wrong webhook signature gets 401, and nothing is stored.
- **Then record the App Review screencast** (connect WhatsApp, then a message arriving) and submit App Review + access verification in the Meta app dashboard.
- **M7 is not ready for real schools** until its plan records both the Android walkthrough (`docs/ANDROID.md`) and the Meta test above. Keep `WHATSAPP_DRIVER=fake` everywhere until then. Use `meta` only on your own computer for that test, with Meta's test number and your own phone.

### M8 · Push, subscriptions, admin panel

**Scope**
- Device tokens and the Expo push driver.
- Notification events: failed messages, WhatsApp `action_needed`, schedule changes by the owner, new student for a trainer.
- `subscription.expire` job and the read-only banner.
- Admin: school detail (usage, WhatsApp status, template status), message log and dead letters, audit log search, read-only impersonation.

**Read:** Roles (Admin); Flows J, H.6; Screens → Admin.

**You do**
- Choose the Android app ID, for example `in.yourbrand.app`. It can't change after the first store release.
- Set up Expo and Firebase and build the app for your phone, as `docs/ANDROID.md` describes under "Real push on your own phone".

**You check**
- With a development build on your phone: the owner moves a trainer's class and the trainer's phone gets a push.
- Expire a school: the owner sees a banner and can still export reports.
- The admin can open a school read-only but no save button works. Afterwards the audit log shows who looked, when and why.
- **Real pushes are not proven** until the M8 plan records the Android walkthrough and the phone test. Keep `PUSH_DRIVER=fake` everywhere until then. Use `expo` only on your own computer for that test.

### M9 · Hardening and deployment

**Scope**
- Security pass against the Code Review Rules.
- An automated cross-tenant test generated from the route list, covering every endpoint.
- Sentry in API, worker and app; logs without phone numbers or tokens.
- Playwright end-to-end test on the web build (login → admit → tick → undo → record payment).
- Dockerfiles (worker image based on the Playwright image), `docker-compose.prod.yml`, `Caddyfile`.
- GitHub Actions deploy workflow (build → ECR → deploy to EC2 over SSM).
- `docs/RUNBOOK.md` (deploy, rollback, restore a backup, rotate secrets, handle a data breach).
- A staging environment.

**You do, with [`docs/RUNBOOK.md`](RUNBOOK.md):**
- Prepare the AWS account and create the test server from the template (chapters 1 and 2). It includes the database, files, secrets, logs and alarms.
- Point `app-staging.` and `api-staging.` of your domain to the server.
- Create the GitHub environment `staging` and protect `main`.
- Press **Deploy**, create the first admin and connect Sentry (chapter 3).

**You check**
- The staging URL works on the web and phone.
- Restore last night's RDS snapshot into a new instance, following the runbook.
- Sentry receives a test error from each of the three apps.

### M10 · Store release and pilot

**Scope**
- `app.config.ts` identifiers, icons, splash, version numbers; EAS profiles; the EAS Submit configuration.
- `/privacy` and `/terms` pages in the web build.
- A draft of the Play "Data safety" and Apple privacy answers in `docs/store/`.
- Store listing text.
- **CSV import of existing students** for onboarding pilot schools.
- A pilot checklist in `docs/PILOT.md`.

**You do**
- Build with EAS and upload to Play internal testing and TestFlight.
- Fill in the store forms using Codex's drafts.
- Submit for review.

**You check**
- Install from internal testing / TestFlight.
- Run a full day as a pilot school (admissions, ticks, payments, export).
- Onboard school 1 through Embedded Signup with coexistence and send a real receipt.

---

## Part 6 · Pilot (4 weeks)

**Before the first school:** check that `docs/plans/M7-whatsapp.md` records the Android walkthrough and the real Meta test. Only then set `WHATSAPP_DRIVER=meta` on the server.

1. Onboard 2–3 schools: create the school in Admin, connect WhatsApp together with the owner (they need their phone and Facebook login), add a payment method in Meta, and import their students by CSV.
2. Week 1: sit with each owner for one morning. Watch trainers use Today and Tick in the field (sunlight, one hand, weak network).
3. Every week: check Admin → Messages for failures and quality ratings, and Sentry for errors.
4. Collect feedback in `docs/feedback/` (one file per school). At the end, ask Codex to propose phase 2 from the feedback and the "Phase 2 or later" list.

---

## Part 7 · Troubleshooting

| Problem | Fix |
| --- | --- |
| Codex ignores AGENTS.md | Start Codex from the repo root and trust the project. Ask it "which AGENTS.md files did you load?" |
| Codex wants to install an unlisted package | Ask why. If it's justified, add it to DECISIONS → Approved dependencies yourself |
| Phone can't reach the API | Use your laptop's LAN IP in `EXPO_PUBLIC_API_URL` and allow the port through the firewall, or use a tunnel |
| RLS test fails with "permission denied" | A table is missing its `GRANT` or a policy; run the `add-tenant-table` skill's checklist |
| Exclusion constraint error on migrate | `btree_gist` must be created before the constraint, in an earlier migration |
| A Prisma migration wants to drop policies or constraints | Prisma can't model them. Delete those `DROP` lines from `migration.sql` before applying; the schema-guard test catches anything you miss |
| Screen shows no data, but the database has rows | A query ran outside `withSchool()`'s `tx`, so RLS hid everything. Find the query that isn't using `tx` |
| "Transaction already closed" / P2028 timeout | Something slow is inside `withSchool`. Move network calls to a job (outbox rule); give reports a larger `timeoutMs` |
| `Do not know how to serialize a BigInt` | Convert `$queryRaw` bigint results with `Number()` inside `packages/db` |
| Meta webhooks not arriving | Check the tunnel URL in the Meta app, the verify token, and that the app is subscribed to the school's account |
| Template rejected | Remove anything promotional; keep the variables clearly transactional; resubmit as `_v2` |
| Expo package version errors | `npx expo install --fix` |

---

## Appendix A · Codex cloud (optional)

Cloud tasks run in OpenAI's containers. The setup script has internet access; the agent phase has internet **off** by default, and secrets are removed before it starts. Docker isn't available, so install Postgres in the setup script:

```bash
corepack enable
pnpm install --frozen-lockfile
sudo apt-get update && sudo apt-get install -y postgresql redis-server
sudo service postgresql start && sudo service redis-server start
sudo -u postgres psql -f docker/postgres/init/01-roles.sql
```

Set the environment variables in the cloud environment settings. Use the same values as `.env.example`, but with ports 5432 and 6379. If the database or Redis isn't reachable during the agent phase, keep DB-dependent tasks local and use cloud tasks only for UI and pure-logic work, and for PR reviews.

## Appendix B · A rough calendar

These are guesses for one developer working with Codex, assuming the external approvals in Part 1 run in parallel:

- Weeks 1–2: M0–M2.
- Weeks 3–4: M3–M4.
- Week 5: M5–M6.
- Weeks 6–7: M7–M8.
- Week 8: M9.
- Weeks 9–10: M10 and store review, then the 4-week pilot.

Meta App Review and the D-U-N-S number are the usual critical path, not the code.
