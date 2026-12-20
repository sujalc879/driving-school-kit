# Driving School SaaS

A multi-tenant app for Indian driving schools. Owners and trainers use one app on Android, iOS and the web; students get WhatsApp updates from their school's own number.

## Start here

| If you are… | Read |
| --- | --- |
| The founder / developer | `docs/BUILD_GUIDE.md`: accounts to open in week 1, computer setup, and the Codex prompts for milestones M0–M10 |
| Codex (or any coding agent) | `AGENTS.md`, then `docs/ARCHITECTURE.md` |
| Anyone asking "why is it like this?" | `docs/DECISIONS.md` and `docs/RESEARCH_NOTES.md` |

## Run the development stack

```bash
nvm install
nvm use
command -v corepack >/dev/null || npm install --global corepack
corepack enable
test -e .env || sed "s|^DATA_ENCRYPTION_KEY=$|DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env.example > .env
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate
pnpm db:migrate -- --test
pnpm db:seed
pnpm verify
pnpm dev
```

Open the web URL printed by Expo. Sign in as `admin@example.test` with the initial password printed by `pnpm db:seed`. On first sign-in, enter the setup key in a time-based authenticator and confirm its six-digit code. In **Schools**, create a school and owner with a temporary password. The owner signs in on web or native, changes the password and reaches Home. The seed also provides `owner1@example.test` and `owner2@example.test` with the initial demo password. The public health screen is at `/health`.

For desktop web use `APP_URL=http://localhost:8081` and `EXPO_PUBLIC_API_URL=http://localhost:4000`. This keeps the browser and its secure refresh cookie on loopback. For a USB-connected Android running SDK 58-compatible Expo Go, run `adb reverse tcp:4000 tcp:4000`, then open the Expo project on the phone. For a Wi-Fi-only phone, use a separate Metro instance with the laptop LAN IP as the native API URL. Keep the desktop web API on localhost. The [M2 ExecPlan](docs/plans/M2-auth-roles-admin-schools.md) includes the commands and manual checks.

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

## Try owner setup

Use the [M3 walkthrough](docs/plans/M3-school-setup.md#concrete-steps) for a disposable school database. Keep the existing development volume and secrets. Sign in with `owner1@example.test` and the initial password printed by the disposable seed. Use `owner2@example.test` to check isolation.

Set the working week and logo in Settings. Add a course with the 25 default lessons and add a trainer. Open **Add student**, pick a free time and save. Check the schedule from the student's profile. Add a holiday on a class date and verify the replacement at the end of the window. Removing the holiday restores the original date. M3 records admissions without payments or messages. The [acceptance steps](docs/plans/M3-school-setup.md#validation-and-acceptance) include exact dates and the physical phone checks.

## What's in this kit

```
AGENTS.md                      rules Codex follows everywhere (+ nested AGENTS.md per app/package)
.codex/config.toml             project defaults for Codex (sandbox + approvals)
.agents/skills/                repo skills: add-tenant-table, add-api-endpoint, verify-change
docs/ARCHITECTURE.md           product + system design v3 (source of truth)
docs/DECISIONS.md              ADR log + approved dependencies
docs/RESEARCH_NOTES.md         external facts checked 7 Dec 2026 (Meta, stores, DPDP, Codex)
docs/BUILD_GUIDE.md            step-by-step build plan with Codex prompts
docs/PLANS.md                  how Codex writes ExecPlans (docs/plans/)
docker-compose.yml             local Postgres + Redis
docker/postgres/init/          database roles for RLS
.env.example                   every env var with safe dev values
.github/workflows/ci.yml       lint + typecheck + test on every PR
```
# driving-school-kit
