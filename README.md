# Driving School SaaS

A multi-tenant app for Indian driving schools. Owners and trainers use one app on Android, iOS and the web; students get WhatsApp updates from their school's own number.

## Start here

| If you are… | Read |
| --- | --- |
| The founder / developer | `docs/BUILD_GUIDE.md`: accounts to open in week 1, computer setup, and the Codex prompts for milestones M0–M10 |
| Codex (or any coding agent) | `AGENTS.md`, then `docs/ARCHITECTURE.md` |
| Anyone asking "why is it like this?" | `docs/DECISIONS.md` and `docs/RESEARCH_NOTES.md` |
| Running it on a real server | [`docs/RUNBOOK.md`](docs/RUNBOOK.md): set up AWS, deploy, go back, restore a backup, react to a data breach |

## Run the development stack

```bash
nvm install
nvm use
command -v corepack >/dev/null || npm install --global corepack
corepack enable
test -e .env || sed "s|^DATA_ENCRYPTION_KEY=$|DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env.example > .env
pnpm install --frozen-lockfile
pnpm --filter @ds/worker exec playwright install chromium
docker compose up -d --wait
pnpm db:migrate
pnpm db:migrate -- --test
pnpm db:seed
pnpm verify
pnpm dev
```

Open the web URL printed by Expo. Sign in as `admin@example.test` with the initial password printed by `pnpm db:seed`. On first sign-in, enter the setup key in a time-based authenticator and confirm its six-digit code. In **Schools**, create a school and owner with a temporary password. The owner signs in on web or native, changes the password and reaches Home. The seed also provides `owner1@example.test` and `owner2@example.test` with the initial demo password. The public health screen is at `/health`.

For desktop web use `APP_URL=http://localhost:8081` and `EXPO_PUBLIC_API_URL=http://localhost:4000`. This keeps the browser and its secure refresh cookie on loopback. For Android use the [DrivingSchoolTest setup and smoke test](docs/ANDROID.md). The emulator has its own ADB target and can run alongside the web app. Leave personal phones and their USB mappings alone.

For a local checkout from M1, ensure the ignored `.env` has a 32-byte base64 `DATA_ENCRYPTION_KEY` and at least 32 bytes each for `JWT_ACCESS_SECRET` and `REFRESH_TOKEN_PEPPER`. Generate independent values before first use with `openssl rand -base64 32`. Preserve any keys already in use. `pnpm build` compiles the workspace and exports the web app.

To inspect M1 tenant isolation, run `docker compose exec postgres psql -U app_user -d driving_school` and enter the following statements. The three counts should be 0, 6, and 0.

```sql
SELECT count(*) FROM students;
BEGIN;
SELECT set_config('app.school_id', 'dc500000-0000-4000-8001-000000000001', true);
SELECT count(*) FROM students;
COMMIT;
SELECT count(*) FROM students;
```

## Rehearse production

`pnpm rehearsal up` builds the production images and starts them on your computer with the same script as on a real server. It needs Docker and the ports 80 and 443. Stand-ins replace AWS, and nothing is sent. It has its own database and never touches the development data.

```bash
pnpm rehearsal up
pnpm rehearsal admin you@example.test   # prints a password that works once
pnpm --filter @ds/e2e exec playwright install chromium
pnpm e2e                                # a browser plays a school's first day
pnpm rehearsal down
```

Open `https://app.ds.localhost`. The certificate is home-made, so the browser warns once. [Chapter 10 of the runbook](docs/RUNBOOK.md#10-rehearse-at-home) shows more.

## Try owner setup

Use the [M3 walkthrough](docs/plans/M3-school-setup.md#concrete-steps) for a disposable school database. Keep the existing development volume and secrets. Sign in with `owner1@example.test` and the initial password printed by the disposable seed. Use `owner2@example.test` to check isolation.

Set the working week and logo in Settings. Add a course with the 25 default lessons and add a trainer. Open **Add student**, pick a free time and save. Check the schedule from the student's profile. Add a holiday on a class date and verify the replacement at the end of the window. Removing the holiday restores the original date. M3 records admissions without payments or messages. The [acceptance steps](docs/plans/M3-school-setup.md#validation-and-acceptance) include exact dates. Use the emulator for Android checks.

## Try the trainer schedule

Follow the [isolated M4 walkthrough](docs/plans/M4-trainer-schedule.md#validation-and-acceptance) with the [emulator and disposable services](docs/ANDROID.md). As Suresh, open Ravi’s 7 AM class, tick a lesson, then tap **Undo** within 60 seconds. Mark an absence the following morning and check that the count is unchanged. Agree on a new time in the fixture and check the owner’s Schedule. **Home** lists clashes that an owner can move or cancel.

The worker fills the next seven working days at 12:30 AM IST. Lesson messages are skipped until the school connects WhatsApp, and pushes use the fake driver. No external delivery is required.

## Try WhatsApp delivery

Everything here is simulated. Nothing reaches Meta or a phone. Set up a fresh pair as in the [M7 walkthrough](docs/plans/M7-whatsapp.md#validation-and-acceptance), with random `META_APP_SECRET` and `META_WEBHOOK_VERIFY_TOKEN` values shared by the API and the helper. Sign in as `owner1@example.test`.

Open **Settings → WhatsApp settings → Simulate connection**, then **Start test**. Run the helper to play the people outside the app. It signs each event, posts it to the local webhook and refuses any other environment.

```sh
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts confirm   # answers the owner test
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts read      # Aarav reads the lesson update
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts fail      # Aarav's receipt can't be delivered
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts stop      # Aarav sends STOP
m4_disposable --filter @ds/worker exec tsx src/whatsapp/demo.ts inspect   # statuses and counts only
```

Tick a lesson for Aarav Demo and wait 60 seconds before `read`. Record a payment and wait for **Sent** before `fail`, then use **Resend** on Home. Real delivery needs the Meta setup in the [build guide](docs/BUILD_GUIDE.md) and a separate, authorized test.

## Try the admin panel and an ended plan

Sign in as `admin@example.test` with the demo password and an authenticator. **Open school** shows a school's counts and its WhatsApp state. **Messages**, **Failed jobs**, **Templates** and **Audit log** cover all schools. The first two never show a student, a phone number or a message text. The audit log shows what changed. No page shows a password or token.

To see what an owner sees, give a reason under **Help this owner** and choose **Open read-only view**. It ends after 30 minutes, when you choose **Leave** or when you reload the page. The server refuses every change, and the audit log keeps your reason.

Set **Last usable day** to yesterday under **Edit plan**. The owner gets a banner on every page and can still export reports. The nightly job then records the plan as expired. A later date opens the school again. Put a phone number or email address in `EXPO_PUBLIC_SUPPORT_CONTACT` to show it in the banner.

Pushes use a fake driver, which sends nothing. The [real push test](docs/ANDROID.md#real-push-on-your-own-phone) needs your own phone and an app ID.

## Try fee collection reports

Use the [M6 disposable setup and checks](docs/plans/M6-fee-collection-reports.md#concrete-steps). Run the migrations and demo seed on the temporary instance, then start the API, worker and Expo with the same local file directory and fake drivers. Sign in as `owner1@example.test` using the private seed output. Open **Home → Fee collection**. Tap the period label to choose a month, quarter or financial year. April 2026 has one valid ₹1,750 UPI payment and a separate ₹500 void. Q4 of FY 2025-26 has ₹1,000 cash in March.

Select **Export Excel** or **Export PDF**. When ready, download on web or open the [native share sheet](docs/ANDROID.md#check-fee-reports-on-drivingschooltest). Each export captures the whole period when the worker reads it. The file expires after 24 hours. Corrections appear in a fresh export. For reports above 25,000 payments or 16 MiB, choose a shorter period. Screen pagination stays available.

## Try payments and receipts

Use the [M5 disposable walkthrough](docs/plans/M5-money-receipts.md#validation-and-acceptance) for a clean counter, synthetic logo and private login for `owner-m5@example.test`. Keep the API, worker and Redis running. On an existing checkout deploy the reviewed migration before starting M5 services. Install Chromium once before offline tests. The [bundled Noto fonts](apps/worker/assets/fonts/README.md) need no network at render time.

In **Students → Ravi → Record payment**, enter ₹2,000 cash. Check the balance, wait for the original PDF, then download it or dismiss the share sheet without sending. Void with a reason and check both PDFs and the Home totals. The demo owners created by `pnpm db:seed` already have issued numbers. Their next receipt will differ from the fresh walkthrough. Receipt messages need a [connected number](#try-whatsapp-delivery). Keep WhatsApp and push on fake drivers.

The local API and worker resolve `STORAGE_LOCAL_DIR` from the workspace root. Use a private shared directory. On a server, `deploy/aws.yaml` creates a private, encrypted, versioned bucket and gives the programs exactly the rights they need. They can't delete receipts. Tests inject a fake SDK. No live bucket is required.

## What's in this kit

```
AGENTS.md                      rules Codex follows everywhere (+ nested AGENTS.md per app/package)
.codex/config.toml             project defaults for Codex (sandbox + approvals)
.agents/skills/                repo skills: add-tenant-table, add-api-endpoint, verify-change
docs/ARCHITECTURE.md           product + system design v3 (source of truth)
docs/DECISIONS.md              ADR log + approved dependencies
docs/RESEARCH_NOTES.md         external facts checked 7 Dec 2026 (Meta, stores, DPDP, Codex)
docs/BUILD_GUIDE.md            step-by-step build plan with Codex prompts
docs/RUNBOOK.md                the test server on AWS, step by step for a beginner
docs/PLANS.md                  how Codex writes ExecPlans (docs/plans/)
docker-compose.yml             local Postgres + Redis
docker/                        images, web server, database roles for RLS, rehearsal
docker-compose.prod.yml        the programs on one server
deploy/                        AWS template, server script, release script
e2e/                           browser test on the production images
.env.example                   every env var with safe dev values
.github/workflows/ci.yml       lint + typecheck + test, and the browser test on the production images
.github/workflows/deploy.yml   the Deploy button
```
# driving-school-kit
