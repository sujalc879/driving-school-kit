# packages/db — Prisma schema, migrations, RLS

We use **Prisma ORM (current major, v7 at the time of writing)** with PostgreSQL. See ADR-019 in `docs/DECISIONS.md`.

## Layout

```
prisma.config.ts           Prisma config: schema path, migrations path, datasource URL (app_owner) + shadow DB URL
prisma/schema.prisma       models (one file is fine; split with prisma/schema/*.prisma if it grows)
prisma/migrations/         generated SQL + hand-written SQL in the same folders (RLS, constraints, functions)
src/generated/prisma/      generated client (gitignored; `pnpm db:generate`)
src/client.ts              two PrismaClients (app_user, app_admin) via @prisma/adapter-pg; withSchool(); withPlatform()
src/errors.ts              maps Postgres/Prisma errors → AppError codes
src/auth.ts                login lookup via the SECURITY DEFINER function
seed/                      idempotent dev seed
test/                      helpers: resetTestDb(), asSchool(), factories, rls.test.ts
```

## Prisma 7 setup (follow the current Prisma docs if anything below has changed)

- Generator: `provider = "prisma-client"` with an explicit `output = "../src/generated/prisma"`. Import `PrismaClient` from that path, not from `@prisma/client`.
- A driver adapter is required: `new PrismaClient({ adapter: new PrismaPg({ connectionString }) })`. Set `connectionTimeoutMillis` (e.g. 5000) on the adapter; the `pg` default is no timeout.
- Connection URLs for the CLI live in `prisma.config.ts`, not in `schema.prisma`. The CLI uses `DATABASE_MIGRATE_URL` (app_owner) and `SHADOW_DATABASE_URL`.
- `pnpm install` runs `prisma generate` through a `postinstall` script in this package, so types exist before `typecheck`.

## Database roles (created once by `docker/postgres/init/01-roles.sql` locally, and by `src/setup.ts` on every deployment)

| Role | Used by | RLS |
| --- | --- | --- |
| `app_owner` | Prisma CLI / migrations only (`DATABASE_MIGRATE_URL`) | owns the tables; FORCE RLS applies to it too, so it sees no tenant rows |
| `app_user` | API + worker per-school work (`DATABASE_URL`) | `tenant_isolation` policy |
| `app_admin` | admin routes + schedulers (`DATABASE_ADMIN_URL`) | `platform_access` policy (all rows) |

No role has `BYPASSRLS`, so this works the same on AWS RDS. The shadow database (`driving_school_shadow`) is owned by `app_owner`; Prisma uses it only to compute diffs during development.

## withSchool / withPlatform

```ts
export function withSchool<T>(schoolId: string, fn: (tx: Tx) => Promise<T>, opts?: { timeoutMs?: number }) {
  assertUuid(schoolId);                          // reject before touching the DB
  return userClient.$transaction(async (tx) => {
    await tx.$executeRaw`select set_config('app.school_id', ${schoolId}, true)`;
    return fn(tx);
  }, { timeout: opts?.timeoutMs ?? 10_000, maxWait: 5_000 });
}
```

- The setting is transaction-local (`true`), and an interactive transaction keeps one connection, so pooled connections never leak a tenant.
- `@ds/db` exports `withSchool`, `withPlatform`, the `Tx` type, the generated model types and helpers. It **never** exports `userClient` or `adminClient`.
- Keep transactions short. No network calls (Meta, S3, Expo, Playwright) inside them; that's the outbox rule. Long reads (fee reports) may pass a larger `timeoutMs`.
- Don't use `prisma.$transaction([...])` (the array form) for tenant work. It can't run `set_config` first.

## Rules for every tenant table

1. In `schema.prisma`: `schoolId String @map("school_id") @db.Uuid`, `@@unique([schoolId, id])`, `@@map("snake_case_table")`, and `@map` on every column so the database stays snake_case.
2. Relations to other tenant tables are composite: `enrollment Enrollment @relation(fields: [schoolId, enrollmentId], references: [schoolId, id])`.
3. Money fields are `Int` (paise). Timestamps are `DateTime @db.Timestamptz(6)`. Calendar dates are `DateTime @db.Date`.
4. Status fields may be Prisma `enum`s (Postgres enum types). Adding a value is a normal migration; **removing** one needs a hand-written migration.
5. Create the migration with `pnpm db:migration:new -- --name <name>` (it doesn't apply it). Then **append** to that `migration.sql`:

```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <t> TO app_user
  USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
CREATE POLICY platform_access ON <t> TO app_admin USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON <t> TO app_user, app_admin;
```

   Things Prisma can't express also go in hand-written SQL:
   - `CREATE EXTENSION btree_gist` and the `no_trainer_overlap` exclusion constraint;
   - partial unique indexes (e.g. `class_sessions (enrollment_id, generated_for) WHERE generated_for IS NOT NULL`);
   - CHECK constraints (amount > 0 etc.);
   - SECURITY DEFINER functions.
6. **Read every generated `migration.sql` before applying it.** If Prisma tries to `DROP` a policy, constraint, index or function it doesn't know about, delete those lines. A test in `test/schema-guard.test.ts` must check that the exclusion constraint, the partial index and RLS (with both policies) still exist on every tenant table after migrating.
7. Add the table to `test/rls.test.ts`. It must show: (a) school A can't see B's rows; (b) inserting with B's `school_id` as A fails; (c) with no `app.school_id` set, zero rows are visible.
8. Add indexes for every foreign key and for the query paths named in `docs/ARCHITECTURE.md` (`@@index([schoolId, paidOn])` etc.).

There's a skill for this: `.agents/skills/add-tenant-table`.

**Special cases:**
- `users` and `auth_sessions` have a *nullable* `school_id` (null for admins) but get the same two policies, so admin rows are invisible to `app_user`.
- Login runs before any school context exists, so it calls a `SECURITY DEFINER` function owned by `app_owner` (`auth_find_user(login text)`) through `$queryRaw`. Lock its `search_path`.

## Raw SQL

Use the tagged forms only: `tx.$queryRaw\`…\`` and `tx.$executeRaw\`…\``. Never use `$queryRawUnsafe` with input. Use raw SQL for:
- the receipt counter (`INSERT … ON CONFLICT … DO UPDATE … RETURNING last_no`);
- fee report aggregates (`date_trunc`, `sum(...)::bigint`);
- the free-slot query.

`bigint` results come back as JS `BigInt`. Convert them with `Number()` (safe for paise totals) before they leave the db package, or JSON serialisation will fail.

## Error mapping (`src/errors.ts`)

| Postgres / Prisma | AppError code |
| --- | --- |
| `23P01` exclusion violation (no_trainer_overlap) | `SLOT_TAKEN` |
| `23505` / P2002 unique violation on `client_request_id` | return the existing record (idempotent repeat) |
| `23505` / P2002 other | `ALREADY_EXISTS` |
| `42501` / "violates row-level security policy" | `FORBIDDEN` (log loudly: it's a bug) |
| `25006` write or row lock in a read-only transaction | `FORBIDDEN` (log loudly: it's a bug) |
| P2025 record not found | `NOT_FOUND` |
| P2028 transaction timeout | `TIMEOUT` (log with the operation name) |

Raw-query failures can arrive wrapped. Read the Postgres `code` from the driver error the adapter attaches, and test each mapping.

## Migrations: other rules

- **Never edit a migration that has been applied anywhere.** Write a new one.
- Every migration must run on an empty database (`pnpm db:reset`). CI applies them with `prisma migrate deploy`.
- Production applies migrations with `prisma migrate deploy` only, never `migrate dev` or `db push`.

## Seed

`pnpm db:seed` must be idempotent and create:
- 1 admin (`admin@example.test`, password printed to console);
- 2 schools, each with an owner, 2 trainers, 2 courses (25 default lessons), 6 students (one under 18 with guardian consent, one without), enrollments, payments across two financial years, one voided receipt and one holiday.

It runs through `withPlatform` / `withSchool`, not as `app_owner`, because FORCE RLS hides rows from the owner. Use only fake phone numbers in the `+9199999xxxxx` range.
