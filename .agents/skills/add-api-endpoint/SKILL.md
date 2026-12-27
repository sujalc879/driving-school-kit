---
name: add-api-endpoint
description: Use when adding or changing a REST endpoint in apps/api (owner, trainer or admin route), including its request/response schema and the app hook that calls it.
---

# Add an API endpoint

1. **Contract first.** Add the request and response Zod schemas to `packages/shared/src/contract/<feature>.ts` and export them. Trainer-facing response schemas must not contain fee, payment or balance fields.
2. **Route** (`apps/api/src/modules/<feature>/routes.ts`):
   - path under `/v1/owner/…`, `/v1/trainer/…` or `/v1/admin/…`
   - `config: { roles: [...] }`
   - `schema: { body, querystring, params, response }` from the contract
   - handler: `req.withSchool(tx => service.fn(tx, input, req.session))` (`withPlatform` only for `/v1/admin/*`)
   - never read `school_id` from the input
3. **Service** (`service.ts`):
   - a pure function of `(tx, input, session, clock)`
   - throw `AppError('CODE', message, details)` with a code from `@ds/shared/errors` (add new codes there)
   - writes add `audit_log` rows
   - side effects only as outbox rows; enqueue with `afterCommit`
4. **Idempotent creates:** if the app may retry the request (forms on mobile), accept `clientRequestId` and return the existing result on a repeat.
5. **Cross-school check.** Add one valid request to `apps/api/src/cross-school/requests.ts`, with every ID that the endpoint accepts. The test there takes its list from the running API and fails until the new endpoint has one. If the request needs a new kind of record, create it in `world.ts`.
6. **Tests** (`*.test.ts`, `buildApp()` + `app.inject()`). At minimum:
   - a happy path
   - a validation error (400)
   - a wrong role (403)
   - another school's id (404)
   - one business-rule failure
7. **App hook:** add a TanStack Query hook in `apps/app/src/api/hooks/<feature>.ts` using the same contract types. Invalidate the affected queries on success.
8. Run `pnpm verify`. If behaviour visible to users changed, update `docs/ARCHITECTURE.md`.
