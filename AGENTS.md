# AGENTS.md — Driving School SaaS

## What this project is

A multi-tenant SaaS for Indian driving schools.
- Owners and trainers use one Expo app (Android, iOS and web). Admins use the web build.
- Students have no app. They get WhatsApp messages from their school's own number.

Read these before any non-trivial change:
- `docs/ARCHITECTURE.md`: what the product does. **Source of truth.**
- `docs/DECISIONS.md`: why things are the way they are, and the approved dependency list.
- `docs/BUILD_GUIDE.md`: the milestones (M0–M10) and what "done" means for each.
- `docs/RESEARCH_NOTES.md`: external facts (Meta, app stores, DPDP). Do not browse the web to second-guess them; flag anything that looks wrong instead.

If the code and `docs/ARCHITECTURE.md` disagree, **stop and ask**; don't silently pick one. If a task needs a decision to change, add an ADR to `docs/DECISIONS.md` and update `docs/ARCHITECTURE.md` in the same change.

## Repo map

```
apps/api           Fastify REST API under /v1 (auth, tenant data, webhooks)
apps/worker        BullMQ workers + scheduled jobs (PDF, WhatsApp, push, exports, nightly schedule, outbox sweeper)
apps/app           Expo Router app: owner + trainer (native + web), admin (web only)
packages/db        Prisma schema + migrations (incl. hand-written SQL for RLS), withSchool()/withPlatform(), seed
packages/shared    Zod schemas (the API contract), money/date/receipt helpers, permission map
packages/integrations  Adapters with fakes: whatsapp (meta|fake), storage (s3|local), push (expo|fake), pdf (playwright); monitoring (log lines, Sentry)
e2e/               Playwright test of a school's first day on the production images
docker/            Images, Caddy, local database roles, stand-ins for the rehearsal
deploy/            AWS template, server script and release script (docker-compose.prod.yml belongs to them)
docs/              Architecture, decisions, research, build guide, runbook, ExecPlans (docs/plans/)
```

Package names use the `@ds/` scope (e.g. `@ds/api`, `@ds/db`).

## Commands

```
corepack enable && pnpm install
docker compose up -d            # Postgres on :54329, Redis on :63799
test -e .env || sed "s|^DATA_ENCRYPTION_KEY=$|DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env.example > .env
pnpm db:generate                # prisma generate (typed client) — run after any schema.prisma change
pnpm db:migration:new -- --name add_holidays   # create a migration file WITHOUT applying it; review it first
pnpm db:migrate                 # apply pending migrations (prisma migrate deploy)
pnpm db:seed                    # demo admin, 2 schools, owners, trainers, students
pnpm db:reset                   # drop + migrate + seed (dev only)
pnpm dev                        # api + worker + app (web) with watch
pnpm lint                       # Biome
pnpm typecheck                  # tsc --noEmit in every package
pnpm test                       # Vitest; uses the driving_school_test database
pnpm verify                     # lint + typecheck + test. Must pass before you say a task is done.
pnpm --filter @ds/api test -- src/modules/payments   # one package / one folder
pnpm rehearsal up               # production on this computer: real images and server script, stand-ins for AWS
pnpm e2e                        # browser test against the running rehearsal; CI runs both
pnpm rehearsal down             # remove it with its data (never touches the development database)
```

If a command above doesn't exist yet, you are probably in milestone M0: create it.

## Android testing

Use [DrivingSchoolTest](docs/ANDROID.md) for all Android work. Start it automatically with `scripts/android-emulator.sh run` in a long-lived session and use `scripts/android-emulator.sh open` for Expo Go. Keep web checks separate. The helper pins ADB to `-s emulator-5580` and checks the AVD name before device actions. Route every Android command through it. Never enumerate devices, use untargeted ADB, select USB, change other forwards, kill the ADB server or use Expo's automatic Android launcher.

A personal phone may be attached. Leave it completely alone, including its screen, apps and USB forwards. Ask for fresh explicit permission before any physical device access, only for necessary final acceptance. This supersedes historical phone instructions in older plans. Use disposable data, fake integrations and private screenshots without credentials.

## ExecPlans

For any milestone, any feature touching more than one package, and any significant refactor, write an ExecPlan first. It goes in `docs/plans/<milestone>-<slug>.md` and follows `docs/PLANS.md` to the letter. Show the plan and wait for approval unless the user said to proceed. While implementing, keep the plan's Progress, Decision Log and Surprises sections current.

## Non-negotiable rules

1. **Tenant isolation.**
   - Every tenant table has `school_id uuid NOT NULL`, RLS enabled **and forced**, and the policies in `packages/db/AGENTS.md`.
   - Touch tenant data only inside `withSchool(schoolId, tx => …)`, using the `tx` it gives you. `@ds/db` does **not** export a raw `PrismaClient`; don't create one anywhere else (a query outside the transaction sees zero rows).
   - `school_id` comes from the authenticated session, **never** from the request body, query or path.
   - `withPlatform()` (the `app_admin` role) is allowed only in `/v1/admin/*` routes, in job schedulers that list schools, and in commands that a person runs on the server itself (`apps/api/src/cli/`, `apps/worker/src/self-check.ts`). Per-school work inside a job still uses `withSchool()`.
2. **Money** is integer paise (`number`, never float arithmetic on rupees). Convert to rupees only for display, with `formatINR()` from `@ds/shared`.
3. **Time.**
   - The database stores UTC `timestamptz`. Business dates use `Asia/Kolkata`.
   - Get "now" and "today" only from the clock helper in `@ds/shared/time` (it can be injected in tests). Never call `new Date()` directly for business logic.
4. **Payments are immutable.**
   - Only `status → void` (with `void_reason`, `voided_at`) is allowed after insert.
   - The receipt number is taken in the same transaction as the payment.
   - A void writes a new `receipt_files` row; never overwrite a stored file.
5. **Side effects use the outbox.**
   - Create the `messages` / `receipt_files` / export row in the same transaction as the change.
   - Enqueue the BullMQ job **after commit**.
   - Never call Meta, Expo push, S3 or Playwright inside a request transaction.
6. **Idempotency.**
   - Every outbound message has a unique `idempotency_key`.
   - Admission and payment creation accept `client_request_id`; a repeat returns the original result.
7. **WhatsApp sending gate.** Send a template only if all of these hold, and otherwise mark the row `skipped` with a reason:
   - `whatsapp_opt_in` is true;
   - `opted_out_at` is null;
   - for a student under 18, `guardian_consent_at` is set;
   - the school's `whatsapp_accounts.status = connected`.
8. **Trainer data boundary.** Trainer endpoints never return fee, payment or balance fields, and only return the trainer's own students (`trainer_id = session.userId`). Test this.
9. **Audit.** Every create, update, void and delete on students, enrollments, class_sessions, payments, school_holidays and whatsapp_accounts writes `audit_log` in the same transaction.
10. **No real network in tests.** Use the fake adapters (`WHATSAPP_DRIVER=fake`, `PUSH_DRIVER=fake`, `STORAGE_DRIVER=local`). Tests must pass offline and with no secrets.
11. **Secrets.** Never commit secrets or real phone numbers. Add every new env var to `.env.example` with a safe placeholder and a comment.
12. **Logs.** Write log lines and error reports only with `monitor()` from `@ds/integrations/monitoring` (`reportError()` in the app). They hold IDs and codes, never a name, phone number, address with search text, token, body or an error's text. Give an unexpected error to it as the third argument instead of describing it.
13. **Deployment.** The Deploy workflow starts only by hand, only from `main`, and never stores an AWS key. Every migration must also work with the version before it, because going back does not undo it.

## Coding conventions

- TypeScript `strict`. No `any`, and no `@ts-ignore` without a comment explaining why. Use ES modules.
- Validate every external input with Zod. Request/response schemas live in `@ds/shared/contract` and are imported by both API and app.
- API errors use one shape: `{ "error": { "code": "PAYMENT_EXCEEDS_BALANCE", "message": "…", "details": {} } }`, with `SCREAMING_SNAKE_CASE` codes listed in `@ds/shared/errors`.
- API code is organised by feature: `apps/api/src/modules/<feature>/{routes.ts, service.ts, schema.ts, *.test.ts}`. Services take a `tx` argument; routes do auth + validation + `withSchool`.
- Phone numbers are stored as E.164 (`+91XXXXXXXXXX`); normalise with `normalizeIndianPhone()`.
- UI text is English. Rupees display as `₹1,23,456` (en-IN grouping), dates as `07 Dec 2026`, times as `7:00 AM`.
- **Dependencies:** use only packages listed in `docs/DECISIONS.md` → "Approved dependencies". Ask before adding any other production dependency. Dev-only tools are fine if you say so in your summary.
- Small, focused files. Delete dead code; don't comment it out.

## Testing expectations

Add or update tests with every behaviour change. Always test:
- cross-tenant access (school A can't read or write school B) for every new table and endpoint;
- receipt numbering under concurrency (gap-free, no duplicates);
- balance calculation and over-payment refusal;
- session generation (working days, holidays, cap at remaining lessons, clash → `needs_attention`, idempotent re-run);
- tick / undo / last-lesson undo;
- fee report totals (voids excluded, FY boundaries 31 Mar / 1 Apr);
- webhook signature verification (valid, invalid, missing);
- the WhatsApp sending gate.

Integration tests run against real Postgres (the `driving_school_test` DB), connecting as `app_user` so RLS is exercised. Don't mock the database.

## Definition of done

1. `pnpm verify` passes.
2. Tests cover the new behaviour.
3. `docs/ARCHITECTURE.md` / `docs/DECISIONS.md` are updated if behaviour or a decision changed.
4. The ExecPlan's Progress is updated.
5. Your final message lists what changed, how to check it by hand, and anything left undone.

## Git

Do not commit, push or open PRs unless the user asks. Branch names look like `m3-school-setup`. Never rewrite history on `main`.

## Code Review Rules

When reviewing a change, flag:
- any query on a tenant table outside `withSchool()`, or `withPlatform()` used outside admin routes and schedulers;
- a new `PrismaClient` created outside `packages/db`, or `$queryRawUnsafe` / `$executeRawUnsafe` with any user input (use the tagged `$queryRaw\`…\`` form);
- a generated Prisma migration that drops an RLS policy, the `no_trainer_overlap` constraint, a partial index or a CHECK constraint;
- `school_id` read from the request body, query or path;
- any UPDATE or DELETE on `payments` other than voiding, or any overwrite of a stored receipt file;
- external calls (Meta, Expo, S3, Playwright) made inside a request transaction or before commit;
- money handled as rupees with floats, or rounding without an explicit rule;
- a WhatsApp send path that skips the sending gate (rule 7);
- trainer-facing responses that include fee/payment/balance fields;
- a new tenant table without forced RLS, both policies, composite FKs and a cross-tenant test;
- new env vars missing from `.env.example`, or secrets/real phone numbers in code, fixtures or logs;
- a log line or error report that doesn't go through `monitor()`, or a new log field that could hold private data;
- a new trigger, a stored key or wider rights in `.github/workflows/` or `deploy/`.

Leave formatting and lint issues to CI.
