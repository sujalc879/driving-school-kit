# Driving School SaaS

A multi-tenant app for Indian driving schools. Owners and trainers use one app on Android, iOS and the web; students get WhatsApp updates from their school's own number.

## Start here

| If you are… | Read |
| --- | --- |
| The founder / developer | `docs/BUILD_GUIDE.md`: accounts to open in week 1, computer setup, and the Codex prompts for milestones M0–M10 |
| Codex (or any coding agent) | `AGENTS.md`, then `docs/ARCHITECTURE.md` |
| Anyone asking "why is it like this?" | `docs/DECISIONS.md` and `docs/RESEARCH_NOTES.md` |

## Run the M0 scaffold

```bash
nvm install
nvm use
command -v corepack >/dev/null || npm install --global corepack
corepack enable
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
docker compose up -d --wait
pnpm verify
pnpm dev
```

Open the web URL printed by Expo. The screen shows `API: ok` when both local services respond. To run the same screen on a phone, set `EXPO_PUBLIC_API_URL=http://<laptop-LAN-IP>:4000` in `.env`, restart `pnpm dev`, and open the Expo QR code on the same Wi-Fi with an SDK 58-compatible Expo Go client. The worker logs `heartbeat processed` every 30 seconds. The M0 screen opens without a login.

`pnpm build` compiles the workspace and exports the web app. The `db:*` commands are stubs until M1.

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
