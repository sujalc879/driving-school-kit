# Driving School SaaS

A multi-tenant app for Indian driving schools. Owners and trainers use one app on Android, iOS and the web; students get WhatsApp updates from their school's own number.

## Start here

| If you are… | Read |
| --- | --- |
| The founder / developer | `docs/BUILD_GUIDE.md`: accounts to open in week 1, computer setup, and the Codex prompts for milestones M0–M10 |
| Codex (or any coding agent) | `AGENTS.md`, then `docs/ARCHITECTURE.md` |
| Anyone asking "why is it like this?" | `docs/DECISIONS.md` and `docs/RESEARCH_NOTES.md` |

## Quick start (after milestone M0)

```bash
corepack enable && pnpm install
cp .env.example .env
docker compose up -d
pnpm db:reset
pnpm dev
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
