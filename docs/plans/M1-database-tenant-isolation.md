# M1: Build and verify the database tenant boundary

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

A developer can initialize a fresh PostgreSQL database, seed two example driving schools, and use the same database entry points that the API and worker will use. In a PostgreSQL session connected as `app_user`, a query for students returns zero rows before a school is selected and six demo students after a seeded school is selected. Tests prove that all tenant tables enforce the same boundary and reject writes that cross schools. M2 will use the people seeded here to exercise real login screens.

## Progress

- [x] (2026-12-13 11:33 IST) Checked the merged M0 plan against the build guide and wrote `docs/plans/M1-database-tenant-isolation.md`. The existing plan records hosted CI, browser and Android acceptance.
- [x] (2026-12-13 11:34 IST) Populated the empty, ignored `.env` with development defaults from `.env.example`.
- [x] (2026-12-13 11:54 IST) Installed the frozen lockfile with the pinned Node and pnpm, started healthy PostgreSQL and Redis containers, and ran `pnpm verify`. Lint, all six typechecks and all 15 tests passed.
- [x] (2026-12-13 12:06 IST) Configured Prisma 7.10.1, the generated client and the five database commands in the root and database manifests, `packages/db/prisma.config.ts` and `packages/db/scripts/database.ts`. Updated the lockfile, TypeScript configs, Turbo test environment and CI.
- [x] (2026-12-13 12:07 IST) Generated and reviewed `packages/db/prisma/schema.prisma` and `20261213063602_initial_schema/migration.sql`. Deployed the transactional migration to the development and test databases.
- [x] (2026-12-13 12:08 IST) Implemented scoped transactions, login lookup, receipt counters and error mapping in `packages/db/src/`, shared error codes in `packages/shared/src/errors.ts`, the demo data in `packages/db/seed/` and factories and regression tests in `packages/db/test/`.
- [x] (2026-12-13 12:09 IST) Verified the native Expo Go screen on the USB-connected Moto G54 5G. The screen read `API: ok` and the health endpoint returned HTTP 200.
- [x] (2026-12-13 12:11 IST) Added and reviewed `20261213064002_grant_runtime_schema_usage/migration.sql`. Two consecutive local resets migrated and seeded successfully. Reran the seed and verified both schools in psql.
- [x] (2026-12-13 12:13 IST) Ran the frozen install from the local package cache, the database package build and `pnpm verify`. Lint, all six package typechecks and 63 tests passed. The local web screen also displayed `API: ok`. Updated the README, architecture, ADR-020 and this plan.

## Surprises & Discoveries

The Mac initially had an empty `.env` and the Docker socket was unavailable. After Docker Desktop started, the local stack passed verification with the repository's pinned Node 26.14.0 and pnpm 9.15.9.

PostgreSQL rejected a custom function configuration clause during the first migration attempt with `permission denied to set parameter "app.auth_lookup_login"`. The transaction rolled back. The corrected login function sets the value inside its body and restores its predecessor. A test calls it inside a transaction that already has a lookup value and checks that value after return.

The first development reset rebuilt the schema but its seed reported `permission denied for schema public`. A reset recreates the schema and removes the usage grants established by the Docker bootstrap. A separate SQL migration restores usage for the two runtime roles. Both subsequent resets completed with the seed.

## Decision Log

- **Advance one milestone (2026-12-13).** M0 is merged and its plan records the acceptance evidence. The next implementation milestone is M1, which the user asked to proceed with. M2 owns login endpoints and app screens.
- **Use the school primary key as its tenant scope (2026-12-13).** `schools` is the root table. Its policy tests `id` against the transaction's school ID. Every child stores `school_id` and uses the prescribed policy. `users` and `auth_sessions` alone allow a null tenant for platform admins, as specified in the architecture.
- **Constrain pre-authentication reads to one exact login (2026-12-13).** A security-definer SQL function runs with its owner's permissions. Forced RLS still applies to its owner. Give `app_owner` a `users` select policy keyed to a function-local normalized login, whose setting is restored on exit. Restrict function execution to the runtime role, and use a fixed search path and schema-qualified references. Test lookup of a tenant user and a global admin while proving ordinary tenant queries still fail closed.
- **Exercise only disposable databases in destructive validation (2026-12-13).** The development reset command is for the local development database. Tests target the separate `driving_school_test` database. Migration deployment and the seed are safe to rerun.

## Outcomes & Retrospective

M0 passed all 15 baseline tests. The Moto G54 and browser displayed the live health result. M1 is complete locally. Developers can migrate, seed and reset the database and exercise scoped access through the Prisma package. All 18 tables were tested with a second school's rows, an attempted foreign write and an unscoped runtime connection. The changes are uncommitted. Hosted CI can run when the change reaches a branch on GitHub.

## Context and Orientation

`docs/BUILD_GUIDE.md` defines M1 in “Database and tenant isolation”. `docs/ARCHITECTURE.md`, “Data model (PostgreSQL)” and “Rules the schema enforces”, enumerate the 18 tables, tenant relationships, receipt counters, replay keys and trainer overlap constraint. `docs/DECISIONS.md` ADR-019 chooses Prisma 7 with the PostgreSQL adapter, an explicit generated client path, and SQL for PostgreSQL features absent from the Prisma schema language. `packages/db/AGENTS.md` defines the role split, migration commands, test isolation, error mapping and seed counts. The `add-tenant-table` skill defines indexes, policies and test coverage.

Row-Level Security (RLS) is PostgreSQL's per-row access control. The runtime login `app_user` may read and write rows for the current school. `app_admin` is the separate platform login used for platform work. The migration login `app_owner` owns the schema. Forced RLS makes PostgreSQL enforce the policies even for the table owner. A composite foreign key includes both the school ID and the referenced row ID, so a child in one school cannot point at a parent in another. All business dates follow Asia/Kolkata, timestamps use `timestamptz`, and money is integer paise.

The M0 database package has a readiness probe at `packages/db/src/health.ts`. It queries `SELECT 1` without touching tenant data. The environment and role bootstrap are defined in `.env.example`, `docker-compose.yml`, and `docker/postgres/init/01-roles.sql`. `.github/workflows/ci.yml` starts PostgreSQL and Redis, creates roles, installs the workspace, and runs `pnpm verify`. Restore Prisma generation and test database migration in that workflow.

## Plan of Work

**Configure the database package.** Add `packages/db/prisma.config.ts`, `packages/db/prisma/schema.prisma`, and the approved Prisma dependencies in `packages/db/package.json`. Generate a client under `packages/db/src/generated/prisma`, including on workspace install. Load root local configuration while respecting shell and CI environment settings. Install must generate the client before a database is available. Replace root database command stubs and wire CI to deploy the reviewed migration to `driving_school_test` before running tests. Keep the existing health probe entry point.

**Implement and review the data model.** Define Prisma models for `schools`, `users`, `auth_sessions`, `device_tokens`, `whatsapp_accounts`, `whatsapp_templates`, `courses`, `course_lessons`, `students`, `enrollments`, `enrollment_lessons`, `class_sessions`, `school_holidays`, `payments`, `receipt_counters`, `receipt_files`, `messages`, and `audit_log`. Use database constraints for user role scope, replay keys, valid paise and session ranges, and the single owner per school. Index foreign keys and frequent queries such as school payments by `paid_on`, enrollments by trainer and status, dispatchable messages, and sessions by trainer and time. Generate the initial SQL without applying it. Read the SQL, then add forced RLS and its policies, the tenant-safe login function, `btree_gist`, the trainer overlap exclusion, partial indexes, and CHECK constraints. Preserve historical links across receipt voids. Apply the reviewed migration as `app_owner`.

**Implement runtime entry points.** Add `packages/db/src/client.ts` for lazy private clients connected as `app_user` and `app_admin`. Validate school UUIDs before starting a transaction. Set the school ID with a tagged query and keep it local to that transaction. Add `packages/db/src/auth.ts` for the exact login lookup using the runtime role, and `packages/db/src/errors.ts` for known Prisma/PostgreSQL error codes. Since a replay should return the original record, expose a predicate for replay conflicts and let a caller with the required context retrieve and return that record after rollback. Keep app and worker code on the current M0 path until it has operations involving schools.

**Create fixtures and prove the boundary.** Add a repeatable development seed under `packages/db/seed/` and typed factories under `packages/db/test/`. Seed one admin, two schools, an owner and two trainers per school, two courses per school with 25 lessons each, six students per school, an enrollment for each student, paid and voided fixtures spanning the March/April financial-year boundary, preserved original and void receipt rows, and a holiday per school. Include a minor with guardian consent and one without it. Use known demo identities and Argon2id hashes so M2 can use them. Keep the fake data conventional and do not print database credentials. Test each table using an authentic school, another school and an unset school. The catalog guard verifies policies, forced RLS, indexes, constraints and hardened functions. Test that an exclusion violation maps to `SLOT_TAKEN`, duplicate replay keys are distinguishable, and transaction context is cleared when a connection returns to the pool.

## Concrete Steps

Run the following from the repo root. Start Docker Desktop first. Use the Node and pnpm versions pinned by `.nvmrc` and `package.json`.

```sh
test -s .env || cp .env.example .env
docker compose up -d --wait
pnpm install --frozen-lockfile
pnpm verify
```

The M0 verification should pass 15 tests before implementing M1. In the database schema step run `pnpm db:generate`, then `pnpm db:migration:new -- --name initial_schema`. Review the SQL in `packages/db/prisma/migrations/`, add the hand-written database objects and run `pnpm db:migrate`. Run `pnpm db:seed` twice. Apply the reviewed migration to `driving_school_test` with `pnpm db:migrate -- --test` for local verification. Run `pnpm --filter @ds/db test` and `pnpm verify` at each completed stage. Run `pnpm db:reset` twice against the disposable local development database. Both attempts should report successful migration and seed.

## Validation and Acceptance

The first RLS integration test starts with a Prisma model and seeded student fixtures for School A and School B. It should expose the other school's row if the model is applied before the policy and pass after forced RLS is installed. The completed `packages/db/test/rls.test.ts` covers all 18 tables and checks that School A sees its own rows, cannot select, update or delete School B's fixtures, and cannot write School B's scope. It checks zero rows without a tenant and verifies that an A-scoped row cannot reference B's parent. Admin users and sessions with null scope remain invisible to `app_user`. Add dedicated tests for the login function, schema guard, Prisma error mapping, and seed idempotence.

For a manual check, run `docker compose exec postgres psql -U app_admin -d driving_school -c 'select id, name from schools order by name;'` and copy one seeded ID. Start `docker compose exec postgres psql -U app_user -d driving_school`. `select count(*) from students;` should return `0`. Run `select set_config('app.school_id','<school-id>',false);` and repeat the count. It should return `6`. Close the session to clear the setting. There is no login screen in M1. The seed prints the `admin@example.test` credentials for use when M2 supplies that screen.

## Idempotence and Recovery

`pnpm db:generate`, `pnpm db:migrate`, and `pnpm db:seed` can be repeated. Seed with stable keys and leave an existing demo password hash and issued payment intact. Review a migration before applying it. If a migration has been applied in any shared environment, correct it with a new migration. Use `pnpm db:reset` only on the disposable local development database. Do not reset on a shared server or remove a Compose volume to recover from a temporary tooling error. If setup fails with the Docker socket missing, start Docker Desktop and wait for `docker compose ps` to respond before retrying.

## Artifacts and Notes

The M1 verification run passed 49 database tests, 5 shared tests, 4 API tests, 3 app tests and 2 worker tests. In development, `psql -U app_user` returned 0 unscoped students, 6 for Deccan, 0 after commit, and 6 for Konkan. Each scoped query returned only its selected school ID. The database retained six students per school after the extra seed run.

## Interfaces and Dependencies

`@ds/db` retains `createDatabaseHealthProbe(databaseUrl: string)` and exports `Tx`, generated model types, `withSchool<T>(schoolId: string, fn: (tx: Tx) => Promise<T>, opts?: { timeoutMs?: number }): Promise<T>`, `withPlatform<T>(fn: (tx: Tx) => Promise<T>, opts?: { timeoutMs?: number }): Promise<T>`, and `findUserForLogin(login: string)`. The database implements `public.auth_find_user(login text)`. Neither raw Prisma client is exported. The test helpers are available through `@ds/db/test` and connect to the existing `TEST_DATABASE_URL`, `TEST_DATABASE_ADMIN_URL`, and `TEST_DATABASE_MIGRATE_URL`. Runtime uses the existing `DATABASE_URL` and `DATABASE_ADMIN_URL`. Migration generation uses `DATABASE_MIGRATE_URL` and `SHADOW_DATABASE_URL`. No new environment variables or REST endpoints are required.

The approved dependencies are `prisma` (development), `@prisma/client`, `@prisma/adapter-pg`, and `dotenv` for CLI, generation and runtime setup. The development seed uses approved `@node-rs/argon2` so its credentials match the authentication decision in ADR-008. PostgreSQL's `btree_gist` extension provides a GiST operator class for the trainer ID used by the exclusion constraint.

2026-12-13 revision. The reset acceptance check exposed the need for a separate schema-usage migration after the initial migration had already been deployed. The final checks above exercise both migrations in sequence.
