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
test -s .env || cp .env.example .env
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate
pnpm db:migrate -- --test
pnpm db:seed
pnpm verify
pnpm dev
```

Open the web URL printed by Expo. The screen shows `API: ok` when both local services respond. To run the same screen on a phone, set `EXPO_PUBLIC_API_URL=http://<laptop-LAN-IP>:4000` in `.env`, restart `pnpm dev`, and open the Expo QR code on the same Wi-Fi with an SDK 58-compatible Expo Go client. The worker logs `heartbeat processed` every 30 seconds. The M0 screen opens without a login.

`pnpm build` compiles the workspace and exports the web app. The seed creates two schools with six students each. It prints the initial password for `admin@example.test`, `owner1@example.test`, and `owner2@example.test`. The login UI is scheduled for M2.

To inspect M1 tenant isolation, run `docker compose exec postgres psql -U app_user -d driving_school` and enter the following statements. The three counts should be 0, 6, and 0.

```sql
SELECT count(*) FROM students;
BEGIN;
SELECT set_config('app.school_id', 'dc500000-0000-4000-8001-000000000001', true);
SELECT count(*) FROM students;
COMMIT;
SELECT count(*) FROM students;
```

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
