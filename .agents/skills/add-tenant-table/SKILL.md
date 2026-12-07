---
name: add-tenant-table
description: Use when adding a new database table that holds a school's data (anything with school_id), or when adding a tenant-scoped column/relation in schema.prisma. Not for platform-only tables or for pure query changes.
---

# Add a tenant table (Prisma)

Follow every step. A tenant table without forced RLS is a data leak between schools.

1. **Model** (`packages/db/prisma/schema.prisma`):
   - `id String @id @default(uuid()) @db.Uuid`
   - `schoolId String @map("school_id") @db.Uuid`, a relation to `School`
   - `@@unique([schoolId, id])`, so other tables can reference it
   - relations to other tenant tables are **composite**: `@relation(fields: [schoolId, parentId], references: [schoolId, id])`
   - money as `Int` (paise); times as `DateTime @db.Timestamptz(6)`; calendar dates as `DateTime @db.Date`
   - `createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(6)`
   - `@@map("snake_case_name")` and `@map` on columns; `@@index` for each FK and the main query path
2. **Create the migration without applying it:** `pnpm db:migration:new -- --name add_<table>`.
3. **Edit the generated `migration.sql`:**
   - Delete any `DROP` of a policy, constraint, index or function that Prisma doesn't know about.
   - Append:
   ```sql
   ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
   ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON <t> TO app_user
     USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
     WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
   CREATE POLICY platform_access ON <t> TO app_admin USING (true) WITH CHECK (true);
   GRANT SELECT, INSERT, UPDATE, DELETE ON <t> TO app_user, app_admin;
   ```
   - Add any CHECK constraints or partial indexes the table needs.
4. **Apply and generate:** `pnpm db:migrate && pnpm db:generate`.
5. **Tests:**
   - Add the table to `packages/db/test/rls.test.ts` with a factory. It must show: A can't read B's rows; inserting with B's `school_id` as A fails; zero rows with no setting.
   - Add it to the list in `test/schema-guard.test.ts`.
6. **Audit:** if owners or trainers edit the table, writes must add `audit_log` rows (AGENTS.md rule 9).
7. **Docs:** add the table to the Data model table in `docs/ARCHITECTURE.md` (and fix the table count).
8. **Seed:** extend `pnpm db:seed` if the screens need demo data.
9. Run `pnpm db:reset && pnpm verify`.
