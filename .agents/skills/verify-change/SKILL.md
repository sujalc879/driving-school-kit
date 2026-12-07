---
name: verify-change
description: Use before saying any task is done, and when the user asks to check, verify or review work. Runs the full checks and the project's review rules against uncommitted changes.
---

# Verify a change

1. Make sure Postgres and Redis are up (`docker compose ps`). If they aren't running, say so; don't skip the tests.
2. Run `pnpm verify` (lint + typecheck + test). If anything fails, fix it and run it again. Don't report done while anything is red.
3. If `schema.prisma` or migrations changed:
   - Read every new `migration.sql` and confirm it doesn't drop RLS policies, `no_trainer_overlap`, partial indexes, CHECK constraints or functions.
   - Run `pnpm db:generate` and `pnpm db:reset` to prove the migrations apply on an empty database.
4. Review `git diff` against `## Code Review Rules` in the root `AGENTS.md`. Check each rule explicitly and fix any violation.
5. Check docs:
   - Behaviour changed → `docs/ARCHITECTURE.md` is updated.
   - Decision changed → there's a new ADR in `docs/DECISIONS.md`.
   - New env var → it's in `.env.example`.
6. Update the active ExecPlan's Progress and Outcomes.
7. Report:
   - what changed (by package)
   - the test summary line(s)
   - how to check it by hand, with exact steps and the seed logins
   - what's left or risky
