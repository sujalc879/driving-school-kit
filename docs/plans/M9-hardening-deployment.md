# M9: Harden the product and make it ready to run on a real server

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

After M9:

- **A problem on the server becomes visible.** Today a failed request or job leaves no trace. After M9 the API, the worker and the app report every unexpected error to Sentry (a service that collects errors and sends an email) and write a short log line. Neither ever contains a phone number, a student's name, a token or a secret.
- **It is proven on every change that one school can't reach another.** A test takes the list of addresses from the running API and tries each one with the other school's records. A new address without a sample request makes the test fail, so nobody can forget it.
- **The whole product starts from finished images**, the way it runs in production, on one computer with one command. A browser test plays a school's first day on it: sign in, admit a student, tick a lesson, undo it and record a payment.
- **The product owner can put it on AWS.** One template creates everything for a test server (*staging*). One button on GitHub deploys. `docs/RUNBOOK.md` explains each step for a beginner, with a check after each step and a way to remove everything again.

WhatsApp and push stay simulated everywhere, also on the test server.

## Progress

- [x] (2026-12-27 02:57 IST) Read `AGENTS.md` and the package instructions, the M9 section of the build guide, `docs/PLANS.md`, the architecture, the decisions and the M8 outcomes. This session must use the branch `claude/upbeat-ramanujan-bje8ig`. It starts at `main`, commit `b2c9808`.
- [x] (2026-12-27 03:03 IST) Baseline `pnpm verify` passes with 487 tests: 29 shared, 30 integrations, 78 app, 87 DB, 126 API and 137 worker. The first run failed three PDF tests only because this container has another browser build (see Surprises).
- [x] (2026-12-27 03:20 IST) Tried the risky parts outside the repository (see Surprises and Artifacts). Wrote this plan. No code changed.
- [x] (2026-12-27 03:58 IST) The product owner approved this plan with all six recommendations.
- [x] (2026-12-27 04:13 IST) Step 1. Added `packages/shared/src/error-report.ts`, `packages/integrations/src/monitoring/`, `apps/api/src/plugins/request-log.ts`, `apps/api/src/queue-watch.ts` and `apps/worker/src/{log,run-job}.ts`, and installed `@sentry/node` 11.29.0. Every 503 and every failed job now carries its real cause into the log. Both programs report a crash and close the database when they stop. All 502 tests pass. 21 of 21 deliberate faults fail a test. Two first went unnoticed and led to stronger tests.
- [x] (2026-12-27 04:26 IST) Step 2. Added `apps/api/src/plugins/endpoints.ts` and `apps/api/src/cross-school/`. The test compares its list with the router's own tree, tries all 114 routes with about 1,500 requests in 13 seconds, and found no leak. It also enforces that trainers never see money. Thirteen broken addresses are reported by name. 7 of 7 deliberate faults in the real API fail it, among them a new address in `buildApp()`, a new one inside a feature, an open one and a new ID in an old contract. All 504 tests pass.
- [x] (2026-12-27 04:34 IST) Step 3. Reviewed the complete code against every rule (table under Artifacts) and fixed what the plan listed. Added `packages/shared/src/{settings.ts,repository-rules.test.ts}`, `apps/api/src/plugins/proxy.ts` and `@fastify/helmet` 13.2.1. A missing setting now stops a program at once and names itself in the log. Every answer tells browsers not to keep a copy. All 510 tests pass. 10 of 10 deliberate faults fail a test.
- [x] (2026-12-27 04:43 IST) Step 4. Read Expo's pages on Sentry and error screens, installed `@sentry/react-native` 8.28.1 (the version that belongs to SDK 58) and added `apps/app/src/monitoring/`. A real browser, the real API and the real worker sent their reports to a stand-in for Sentry on this computer: right kind, right place, right screen, nothing private. 8 of 8 deliberate faults fail a test. All 513 tests pass. A native build is not checked (M10).
- [x] (2026-12-27 05:50 IST) Step 5. Added `docker/Dockerfile`, `docker/Caddyfile`, `docker-compose.prod.yml`, `docker/rehearsal/`, `scripts/{bundle.mjs,rehearsal.sh}` and the commands `setup`, `migrate`, `admin` and `check`. `pnpm rehearsal up` starts the whole product from finished images: setup by a user without superuser rights, nine migrations over an encrypted connection, five healthy containers and five passed self-checks. It needs about 330 MB of memory plus the PDF browser, so a server with 2 GB is enough. 90 of 90 requests were answered while the API was replaced; the slowest took one second. All 519 tests pass.
- [x] (2026-12-27 05:59 IST) Step 6. Added `e2e/` with `@playwright/test` 1.66.1 and a second CI job, `production`. `pnpm e2e` plays a school's first day in 23 seconds on the production images: 1 passed, also on a fresh setup and with a start on a Sunday, when the school is closed. A student's name written into a log on purpose makes it fail. It has not run on GitHub yet. That happens with the pull request.
- [x] (2026-12-27 06:43 IST) Step 7. Added `deploy/aws.yaml`, `deploy/server/{driving-school.sh,compose.aws.yml}`, `deploy/release.sh`, `docker/build.yml`, `.github/workflows/deploy.yml` and the command `keys`. `pnpm rehearsal up` now runs the real server script, so CI tests a deployment on every pull request, and `pnpm rehearsal broken` shows that a version that can't start leaves the old one running. The template passes `cfn-lint`, and a simulated AWS (`moto`) created the environment from it. Its server preparation and its deployment command ran on a real Amazon Linux 2023 with Docker 25: all five steps, log lines in the simulated CloudWatch, and no password among them. Our S3 driver works with exactly the rights in the template, and deleting a receipt is refused. 9 of 9 deliberate faults fail a test. All 526 tests pass. The real AWS and the real GitHub button are still untested.
- [x] (2026-12-27 07:03 IST) Step 8. Wrote `docs/RUNBOOK.md`, ADR-032 and ADR-033, and updated the architecture, the build guide, the research notes, the `AGENTS.md` files, the README and `.env.example`. The runbook's AWS commands ran against a simulated AWS in an Amazon Linux without a way out, and its server commands ran on the rehearsal. A test keeps the runbook and the tools in step. The final review of all server code found two mistakes, see Surprises.
- [x] (2026-12-27 07:06 IST) Opened the [pull request](https://github.com/sujalc879/driving-school-kit/pull/13) into `main`. The CI job `production` runs on GitHub for the first time there.
- [ ] Product owner only: review and merge the pull request.
- [ ] Product owner only: domain and DNS, AWS setup, first deployment, backup restore, Sentry test errors.

## Surprises & Discoveries

Each of these was seen in this session, not assumed.

- **Errors disappear today.** `apps/api/src/plugins/errors.ts` answers 500 and writes nothing. The five worker queues replace every error with a fixed sentence such as "Receipt job failed". That keeps private data out of the logs, but it also hides the reason.
- **The result of `pnpm build` can't start.** `node apps/api/dist/index.js` stops with `ERR_MODULE_NOT_FOUND`, because our packages point to TypeScript files. Production needs a real build. Bundling only our own code with esbuild works: the API answered `/health` and a login, and the worker processed its heartbeat with plain Node.
- **`pnpm deploy` ignores the lockfile.** It installed 17 package versions that no test ever used, for example another Fastify. A filtered, frozen install keeps every version: 261 packages for the API, 388 for the worker, none outside the lockfile.
- **The documented role setup fails on RDS.** `docker/postgres/init/01-roles.sql` says to run the same statements as the RDS master user. That user is not a superuser, and Postgres 17 stops with `must be able to SET ROLE "app_owner"`. One extra grant fixes it.
- **A test can miss a route.** Routes that `buildApp()` declares directly exist before a test can listen. The list in `support.test.ts` misses the four refusals under `/v1/admin/support/:viewId/*`. The list must be recorded from the first line of `buildApp()`.
- **Behind a proxy, all visitors look like one.** The API sits behind Caddy (the web server that handles HTTPS). `req.ip` is then Caddy's address, so five wrong passwords by a stranger would lock that login for everybody.
- **A forgotten setting would lose receipts.** `STORAGE_DRIVER` silently means `local`, also in production. Receipts would sit inside the container and vanish with the next deployment. WhatsApp and push already demand a choice.
- **Caddy's error log contains what people type.** With the API down it logged `/v1/owner/students?q=Probe%20Name%20%2B919999912345`. Postgres is fine: forced row-level security keeps row values out of its log, which was checked with two provoked errors.
- **There is no way to create the first admin on a real server.** Only the demo seed does it, and it refuses to run there.
- **GitHub changed its sign-in token in 2026.** Repositories created after mid-2026 have fixed ID numbers in the token's subject. Ours is from 7 December 2026. The AWS trust rule needs the new form. Many guides still show the old one.
- **S3 answers "forbidden" instead of "not found" without the list permission.** Our driver relies on "not found" (`NoSuchKey`) before it stores a file. It has never talked to a real S3. Step 5 tests it against a local S3 server with the same permissions as in the template.
- **Six known weaknesses in packages, none in code that we run on the server.** `effect` and `mysql2` belong to the Prisma command line, `unzipper` and `uuid` to parts of exceljs that we don't call, and `minimatch` (twice) to Expo's build tools. Step 3 confirms this and updates what can be updated.
- **Sentry's package collects a lot by default.** Version 11 sends user info, cookies, headers, bodies, search parameters, database values and local variables unless told otherwise. We never hand it an error, a request or a query, load none of its collectors, switch each kind off, and drop every report that isn't ours. Its strict type stops our build when a new version collects one more thing.
- **An outage could use up the month's reports.** Every failed request would send one. The same problem is now sent once in ten minutes. The log still has every line.
- **Fastify ignores a plain number of trusted proxies.** `trustProxy: 1` is in many guides. Version 5.12 treats it as "trust nobody", because a hop count can't tell Caddy from a stranger. A test noticed. We now trust only a neighbour in our own private network.
- **No image installs system packages.** Debian's package server can't be reached from this container. That showed that the API image doesn't need it: migrations run from the worker image, which has OpenSSL already. Prisma's command line stays out of the API image, together with two of the packages that `pnpm audit` names.
- **The self-check found its first mistake at once.** The folder that takes the place of S3 in the rehearsal belonged to the wrong user. Receipts would have failed silently.
- **Amazon Linux has no Docker Compose.** Its package list offers Docker 25 only. A new server downloads Compose 5.8.1 from GitHub and checks its fingerprint.
- **A restored PostgreSQL has no managed password.** AWS offers that switch in its restore command for Oracle only. CloudFormation turns it on in a second step, which AWS's own published source code shows. So a restore goes through the template: one changed value, and server, database and passwords fit together again. The same code shows a trap: if the template ever changes the database's user name, RDS creates a new, empty database.
- **Spare memory stopped a new server.** Where the disk can't hold it, the preparation failed completely. The server works without it, so this is now only a note in its log.
- **The simulated AWS knows only part of the template.** Budget, alarms, metric filters, email, the GitHub sign-in, the bucket rule, the update schedule, the address link and the secret were checked against AWS's schemas only.
- **The first runbook would have failed at the Sentry test.** The app ignores plain errors and everything that doesn't come from its own files, and a line typed into the browser's console is both. The app now has an event for this test. The three test errors were then sent through the finished images to a stand-in for Sentry.
- **CI would have failed on the worker's tests.** Turborepo passes on only the variables that `turbo.json` names, and one was missing. Local runs read it from `.env`. A run in a fresh copy with CI's own settings now covers this.
- **A deployment is noticed for half a second.** Ten visitors a second kept coming during one. 5 of 216 were refused while the web server was replaced. The API side is bridged. A small server will take a little longer.
- **For about two minutes, Docker's log driver talked to the real AWS.** In the simulation it ignored the stand-in address and sent test log lines to CloudWatch in Mumbai with made-up credentials. AWS refused every request, so nothing was created or changed, and the lines held no personal data. The simulation then closed that way twice, by name and by a filter.
- **The web app didn't tell a screen reader what is ticked.** The end-to-end test found it: the web library ignores `accessibilityState`. Five controls now also name their state in the way that both the web and the phone understand: lessons, choices, and three parts of the fee period picker.
- **The S3 driver works against a real S3 server.** Ten cases passed against a local one (moto): versions, no overwriting, a signed link to the exact file, deletion for good. It can't check permissions. `check` does that on the first deployment.
- **This container needs its own certificate inside images.** Its network opens HTTPS connections. Local copies of the base images got that certificate. Nothing in the repository depends on it.
- **Sentry's script is as big as half the web app** (1.6 MB). It now loads with the first report, so nobody downloads it on a day without problems. The scripts that everybody loads kept their size.
- **A technical mistake looked like a lost connection.** The app showed "Connection unavailable" for every `TypeError`. It now says so only for a lost connection.
- **The student list continues after a position.** It asks for IDs greater than the cursor, so a random unknown ID can give another page than another school's ID, although nothing leaks. The cross-school test therefore compares with the direct neighbour of the foreign ID.
- **The baseline failure was the container.** The project's Playwright 1.66.1 looks for browser build 1260 and this container has 1243. Links in `~/.cache/ms-playwright` fixed it. Nothing in the repository was wrong.

## Decision Log

**Approved by the product owner on 2026-12-27, each as recommended.**

1. **How AWS gets set up.** Recommended: one CloudFormation template, a text file that AWS turns into all the parts. It takes one command, gives the same result every time, can be reviewed here and can be deleted as a whole. The alternative is about 60 manual steps in the AWS console.
2. **Where the web pages live.** ADR-013 says S3 + CloudFront. Recommended: serve them from the same server through Caddy. It removes a bucket, a CDN, a certificate in another region and several permissions. Web and API then always have the same version and roll back together, and the complete setup can be tested here. The pages stay plain files, so CloudFront can be added later. This changes a documented decision.
3. **How many environments now.** Recommended: only staging. Production comes from the same template shortly before the pilot (M10). Staging costs about $35 a month plus tax, production about $60 plus tax.
4. **What Sentry may receive.** Sentry stores data outside India. Recommended: only the error's type, its short code, the place in our code, the kind of page or address, the version and a request number. Never the text of an error, a school, a person or an internet address. Our own log in AWS Mumbai also keeps school ID, user ID, record ID and the visitor's internet address, because a break-in can't be investigated without them. It is kept for 400 days. Our reading of the DPDP Rules is one year. The lawyer should confirm this.
5. **When a deployment starts.** Recommended: only when a person presses the button on GitHub, only from `main` and only if CI passed. The alternative is to deploy staging after every merge.
6. **Changing the encryption key.** `DATA_ENCRYPTION_KEY` protects the admins' authenticator secrets and later the schools' WhatsApp tokens. Recommended: the runbook describes a reset, after which admins pair their authenticator again and schools reconnect WhatsApp. No school is connected today. A tool that re-encrypts everything should follow before the first real school connects.

**Made.**

- **Decision: an error's text never leaves the process.** We send its type, code and place in the code. Rationale: texts from Prisma, Redis or a browser can quote a phone number, a query or a password, and no filter finds every name. The line number shows which `throw` it was. Date: 2026-12-27.
- **Decision: own log writer with a closed list of fields.** Fastify's built-in log writes full addresses. Rationale: a list of allowed fields can be proven, a list of forbidden words can't. Date: 2026-12-27.
- **Decision: a foreign ID must give the same answer as an ID that never existed.** The cross-school test compares both answers. Rationale: this also finds leaks through a different status or message, and it needs no list of expected answers. Date: 2026-12-27.
- **Decision: the test finds ID inputs in the contracts.** It walks the Zod schemas (63 school addresses with 67 ID inputs today), so a new ID field in an old address is covered too. Date: 2026-12-27.
- **Decision: at most 100 sign-in tries per internet address in 15 minutes**, next to the existing 5 per login. Rationale: checking a password costs the server real work, and one address can try many logins today. Phone networks put many people behind one address, so the number is generous. Date: 2026-12-27.
- **Decision: the server runs on an ordinary (x86) processor**, `t3a.small`. Rationale: the images tested here and in CI are the ones that run. ARM would save about one dollar a month. Date: 2026-12-27.
- **Decision: the first deployment prepares the database and creates all passwords itself.** They go straight into AWS Secrets Manager. Rationale: nobody has to see, copy or type a secret. Date: 2026-12-27.
- **Decision: the end-to-end test runs against the production images only.** Rationale: one path to maintain, and it proves the images on every pull request. Date: 2026-12-27.
- **Decision: a server command may use `withPlatform()` to create or reset a company admin.** AGENTS.md rule 1 allows it only in admin routes and schedulers, and the first admin has no route. The rule gets this one exception. Date: 2026-12-27.
- **Decision: no database migration in M9.** Date: 2026-12-27.
- **Decision: the rehearsal and the server run the same script**, `deploy/server/driving-school.sh`. A small stand-in answers for AWS. Rationale: the steps of a deployment are then tested on every pull request, not only written down. Date: 2026-12-27.
- **Decision: a version is the number of the deployment and the commit**, for example `12-188c8bb…`. Rationale: the web app contains settings such as the Sentry address. After a changed setting, the same commit needs new images, and an image is never overwritten. Date: 2026-12-27.
- **Decision: every check runs before anything is replaced.** Rationale: a wrong setting then costs nothing. Only a version that passes the checks and still doesn't start is replaced and brought back. Date: 2026-12-27.
- **Decision: the server creates and renews its secrets itself** (`sudo driving-school renew NAME`). A new `DATA_ENCRYPTION_KEY` is refused as long as an admin or a school still needs the old one. Rationale: a beginner never has to see or type a secret, and nobody is locked out by mistake. Date: 2026-12-27.
- **Decision: only `sub` and `aud` of GitHub's token are checked by AWS.** Rationale: they are documented for certain. The environment's rule on GitHub adds "only main", and the workflow checks it once more. Date: 2026-12-27.
- **Decision: files, secrets and logs outlive the environment.** Deleting the template keeps them and a last database backup. Rationale: receipts and the record of who did what must not vanish with one click. The runbook removes them on purpose. Date: 2026-12-27.
- **Decision: containers may use the server's rights in AWS.** API and worker need them for S3. Rationale: the alternative is a stored key. A broken-into container could read this environment's secrets, but it can't delete receipts or reach another environment. Date: 2026-12-27.
- **Decision: the API looks for stuck jobs, not the worker.** Rationale: a worker that stopped can't report itself. Date: 2026-12-27.
- **Decision: `action_needed` is reported when its push event is handled.** Rationale: that happens once, after the commit, and changes no M7 file that the branch `m7-meta-test` may touch. Date: 2026-12-27.

## Outcomes & Retrospective

**Achieved.** Every part of the M9 scope exists and was run in this session, except on the real AWS, the real GitHub button and the real Sentry.

- A failed request or job now leaves a line with its reason, and nothing private. The API, the worker and the app can report to Sentry. That is off until an address is set.
- One school can't reach another on any of the 114 addresses. A new address without a sample fails the build.
- `pnpm rehearsal up` starts the finished images with the real server script. `pnpm e2e` plays a school's first day on them and shows that a version that can't start leaves the old one running. CI does both on every pull request.
- One template, one button and one runbook lead to a test server.

**Checks.** `pnpm verify` passes with 528 tests: 42 shared, 36 integrations, 82 app, 89 DB, 137 API and 142 worker. It also passes in a fresh copy with only the variables that CI sets. `pnpm e2e`: 2 passed. 55 of 55 deliberate faults in the code and 6 of 6 typing mistakes in the runbook fail a test. Two faults first went unnoticed and led to stronger tests.

**Left for the product owner** (runbook, chapters 1 to 5): the domain with two DNS records, the AWS setup, the GitHub environment, the first deployment, a look at the test address on the web and a phone, the restore exercise, and one Sentry test error from each program.

**Left for later.**

- The real Meta test (branch `m7-meta-test`), the Android check and the real push of M8, and everything in M10. WhatsApp and push stay simulated on the server.
- A tool that carries stored data over to a new `DATA_ENCRYPTION_KEY`, before the first real school connects WhatsApp.
- A production environment from the same template. The workflow knows only `staging` today.
- The lawyer should confirm 400 days for the log and the breach chapter.
- Native builds with `@sentry/react-native` were not made here. They belong to M10.
- `pnpm audit --prod` still names six weaknesses in code that the server doesn't run for a user. No compatible fixed version exists today.

**Lessons.** Running the production script itself in the rehearsal found more than any description of it could. Reading my own instructions once more, word by word, found the mistake that no test could see. And a stand-in for a cloud must be cut off from the real one before it starts, not after.

## Context and Orientation

**The product.** Many driving schools share one system. `apps/api` is the API (Fastify), `apps/worker` runs background jobs (BullMQ on Redis: PDF receipts, exports, messages, nightly schedule) and `apps/app` is one Expo app for Android, iOS and the web. `packages/db` holds the database access, `packages/shared` the contracts, and `packages/integrations` the outside services, each with a simulated version.

**Rules that shape M9** (AGENTS.md and Architecture):

- *Tenant isolation.* Every table of a school has a `school_id` and forced row-level security (RLS): Postgres itself hides the rows of other schools. `withSchool(schoolId, fn)` opens a transaction for one school as the database role `app_user`. `withPlatform(fn)` uses `app_admin` and sees all schools. `app_owner` only runs migrations. The school always comes from the sign-in, never from the request.
- *No network in tests*, and no secrets in the repository, which is public. GitHub's action logs of a public repository are public too.
- *Hosting* (ADR-013): AWS Mumbai, one server with API, worker and Redis in Docker Compose behind Caddy, a managed Postgres (RDS), S3 for files, images from GitHub Actions through ECR (AWS's image store), Sentry for errors.
- *Monitoring* (Architecture, "Security, reliability and operations"): Sentry in all three programs, and alerts on queue depth, dead letters (jobs that failed for the last time) and WhatsApp `action_needed`.

**What exists and is reused.** `GET /health` checks Postgres and Redis. Both programs react to `SIGTERM`. `.github/workflows/ci.yml` runs `pnpm verify` on every pull request. `.env.example` already has `SENTRY_DSN` and `EXPO_PUBLIC_SENTRY_DSN`. The S3 driver is written (`packages/integrations/src/storage/s3.ts`). `schoolDigest`, `classroom()` and `adminFixture()` create test schools and prove that nothing changed. `support.test.ts` already takes addresses from the running app. `guards.test.ts` checks roles with a list written by hand. `docker/postgres/init/01-roles.sql` creates the local roles.

**What does not exist.** Any log or Sentry code, a build that can start, Dockerfiles, a production compose file, a deploy workflow, a runbook, an end-to-end test and a way to create an admin on a server.

**Out of scope.** The real Meta test (branch `m7-meta-test`), the Android check for M8, the real push and everything in M10. M9 does not touch that branch or the M7 part of the build guide.

**Finished here, or needs the product owner:**

| Part | Without AWS | Needs the product owner |
| --- | --- | --- |
| Security pass, cross-school test | all of it | – |
| Logs and Sentry | code, tests, off by default | a Sentry account, then one test error from each program |
| End-to-end test | all of it, also in CI | – |
| Images, compose, Caddy | all of it, started and tested here | – |
| Deploy workflow | written and checked, the server script tested with a stand-in for AWS | the first real run |
| Staging | template written, checked and created in a simulated AWS | domain, AWS setup, DNS, first deployment |
| Runbook | written, the parts that run here are rehearsed | the backup restore exercise |

## Plan of Work

Each step leaves the repository working, adds its tests, ends with `pnpm verify`, updates this file, and is committed and pushed.

**Step 1. Logs and error reports without private data.** Add `describeError()` in `packages/shared/src/error-report.ts`. It turns any error into its type, a short code and the places in the code. It never returns the text. Add `packages/integrations/src/monitoring/` with `monitor(service)`. It writes one JSON line per event. With `SENTRY_DSN` set, and never in tests, it also sends the same summary to Sentry through `@sentry/node`, whose automatic collectors are all switched off. Every log field has a fixed name and a pattern. In the API, `src/plugins/request-log.ts` writes one line per request with the address pattern (`/v1/owner/students/:id`), status, duration, request number, school, user and record ID. `errors.ts` reports unexpected errors and database refusals, which are always our own bug. In the worker, one `runJob()` replaces the five copies of "catch and hide". It reports the last failed try as a dead letter. A check every minute reports a queue whose oldest job waits longer than ten minutes. A WhatsApp connection that turns to `action_needed` is reported too. Both programs also report a crash and close the database when they stop.

**Step 2. The cross-school test.** Record every route from the first line of `buildApp()` in `src/plugins/endpoints.ts`, and let `support.test.ts` use it too. Add `apps/api/src/cross-school/`. A table gives one valid request for each address, made from the records of any test school. The test sorts the addresses by how they are protected, never by name: owner and trainer addresses, admin addresses, and an exact short list of public ones (sign-in, health, webhook). For each school address it proves five things. It works for its own school, so the sample is real. Without a sign-in, or with the wrong role, it refuses. With one ID of the other school it answers exactly as for an ID that never existed. With all IDs of the other school it returns nothing of that school. Naming the other school in the address or body is refused. Afterwards every row of the other school is unchanged and no job was created for it. The read-only copies for support get the same treatment. Two deliberately broken addresses prove that the test notices a leak and a missing sample. The same run collects the log and proves that it contains no name, phone number or token.

**Step 3. Security pass.** Review the complete code against every Code Review Rule and write the result here as a table. Fix what is known already: trust exactly one proxy in production, demand a storage choice in production, limit sign-in tries per internet address, and send security headers from the API with `@fastify/helmet`. Turn the rules that a program can check into a test, `packages/shared/src/repository-rules.test.ts`: where `withPlatform` may be used, no second database client, no unsafe raw SQL, every setting present in `.env.example`, and no real phone number, email address, AWS account number or key in any tracked file.

**Step 4. Error reports from the app.** Add `apps/app/src/monitoring/` with `@sentry/react-native` in the version that belongs to Expo SDK 58, after reading Expo's page for it. It loads only if `EXPO_PUBLIC_SENTRY_DSN` was set at build time. It catches unexpected errors of a screen and of the page, and sends the summary from Step 1 with the screen's pattern (`/students/[id]`), never the address. Automatic collectors, screenshots and the native crash handler stay off. A failed screen shows "Something went wrong" and **Try again**. The web build gets source maps, which make its reports readable. They reveal nothing that the public repository doesn't. Native builds are checked on the Mac in M10.

**Step 5. Production images and a rehearsal.** The `build` scripts of the API and the worker bundle our code with esbuild. `docker/Dockerfile` builds three images: `api` on `node:26.14.0-bookworm-slim`, `worker` on Playwright's image with our Node version, and `web`, which is Caddy with the exported web app. Containers run without root rights and with a read-only disk. `docker-compose.prod.yml` starts `web`, `api`, `worker` and `redis`, and has one-time commands for `setup`, `migrate`, `check`, `keys` and `admin`. Each container gets only the settings that it needs, so only `setup` and `migrate` know the owner's database password. `docker/Caddyfile` handles HTTPS, sends the security headers of the web app, passes `api.` on to the API, holds requests while the API restarts, and logs no addresses. Small programs come with the images: `setup` creates the database's roles without superuser rights and can be repeated, `admin` creates or resets a company admin and shows a one-time password, `check` proves that the database, row security, Redis, storage and the PDF browser work, and `keys` proves that the encryption key opens what is stored. `pnpm rehearsal up` starts all of it on one computer. Stand-ins replace AWS: a Postgres that demands encryption and has a master user without superuser rights, and private local files. Measure memory to confirm the server size. Outside the repository, run the S3 driver once against a local S3 server.

**Step 6. The end-to-end test.** Add `e2e/` with `@playwright/test`. The test starts from an empty rehearsal and uses only the browser: the new admin pairs an authenticator and creates a school, the owner replaces the temporary password, adds a course and a trainer and admits a student, the trainer ticks a lesson, undoes it and ticks again, and the owner records a payment, sees the new balance and downloads the PDF. It fails on any console error, any blocked resource and any private data in the logs of all containers. It must work at any time of day. `ci.yml` gets a second job that builds the images and runs this test.

**Step 7. AWS and the deploy workflow.** `deploy/aws.yaml` creates one environment (see the table below). `deploy/server/driving-school.sh` runs on the server: read settings and secrets, download the images, prepare and migrate the database, check, start, and go back to the previous version if the new one doesn't start. It travels inside the API image, so each version brings its own. `.github/workflows/deploy.yml` starts only by hand (`workflow_dispatch`). It refuses any branch but `main` and any commit without a green CI. It signs in to AWS with GitHub's short-lived token, builds and uploads the images, and asks AWS Systems Manager (SSM) to run exactly one prepared command on the server with a version number. The role that GitHub receives can do nothing else. A rollback is the same button with an older version. Account numbers are masked, because the log is public. A test keeps these promises: no other trigger, no stored key, no foreign action without a fixed version. Check the template with `cfn-lint`, create it in a simulated AWS (`moto`), check the workflow with `actionlint`, and run the server script against a stand-in for AWS, including a broken version that must be rolled back. Nothing talks to a real AWS account.

**Step 8. Runbook, documents, review and pull request.** Write `docs/RUNBOOK.md` for a beginner: what you need, setting up staging, first deployment, first admin, Sentry, deploy, rollback, restore a backup (exercise and real case), rotate each secret, a lost admin phone, a data breach (who to tell, what to save, how to stop it), pause staging to save money, and remove everything. Every command runs in AWS CloudShell, a terminal in the browser, so no AWS key ever reaches a computer. Each step ends with a check and the expected answer. Update `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (ADR-032 for logs and error reports, ADR-033 for hosting and deployment), the M9 part of `docs/BUILD_GUIDE.md`, the `AGENTS.md` files, `README.md` and `.env.example`. Review the whole change against every Code Review Rule. Open a pull request into `main` and don't merge it.

### AWS parts for staging, with a rough monthly cost

Prices come from AWS's public price list for Mumbai (27 December 2026, 730 hours a month).

| Part | What it is for | $ a month |
| --- | --- | --- |
| Server, EC2 `t3a.small` (2 GB) | API, worker, Redis, Caddy | 8.98 |
| Fixed public address | your domain points to it | 3.65 |
| Server disk, 30 GB, encrypted | system and images | 2.74 |
| Database, RDS PostgreSQL 17 `db.t4g.micro` | not reachable from the internet | 15.33 |
| Database disk, 20 GB, with 7 days of backups | point-in-time recovery | 2.62 |
| Secrets Manager, 2 secrets | all passwords and keys | 0.80 |
| Image store, ECR, about 3 GB | the last 10 versions | 0.30 |
| Files, S3, under 1 GB | receipts, reports and logos: private, encrypted, versioned | 0.03 |
| Logs, CloudWatch, under 5 GB | log lines for 400 days, 3 alarms | 0.00 |
| Network, roles, SSM, sign-in for GitHub, budget alert | glue | 0.00 |
| **Total** | about **$41** with 18% GST | **about 34.50** |

The template creates all of these. By hand, the product owner turns on two-step sign-in for the AWS account, runs the template, adds two DNS records, adds one GitHub environment and presses **Deploy**. Outside AWS, a domain name is needed (both `app-staging.` and `api-staging.` must be under it, or browsers drop the sign-in cookie) and a Sentry account, whose free plan is enough. Stopping the server and the database when nobody tests saves about two thirds. With CloudFront instead (decision 2) add a second bucket, a distribution, a certificate in the US region and one more DNS record, at almost no extra cost.

## Concrete Steps

Run from the repository root with Node 26.14.0, pnpm 9.15.9 and Docker.

```sh
docker compose up -d --wait
export WHATSAPP_DRIVER=fake PUSH_DRIVER=fake STORAGE_DRIVER=local
pnpm verify                 # expect 6 packages and 487 tests before any change
```

```sh
# Step 1
pnpm --filter @ds/integrations add @sentry/node
pnpm --filter @ds/shared test && pnpm --filter @ds/integrations test src/monitoring
pnpm --filter @ds/api test src/plugins && pnpm --filter @ds/worker test src/run-job.test.ts
# Steps 2 and 3
pnpm --filter @ds/api test src/cross-school
pnpm --filter @ds/api add @fastify/helmet
pnpm --filter @ds/shared test src/repository-rules.test.ts && pnpm audit --prod
# Step 4
(cd apps/app && npx expo install @sentry/react-native) && pnpm --filter @ds/app test
# Steps 5 and 6
pnpm rehearsal up           # builds, sets up, migrates, starts and checks
pnpm e2e                    # expect 2 passed
pnpm rehearsal down         # removes the containers and their data
# After every step
pnpm verify && git diff --check
git add -A && git commit && git push -u origin claude/upbeat-ramanujan-bje8ig
```

Tools for checks in Step 7 run in throwaway containers and are not added to the repository: `cfn-lint`, `moto` and `actionlint`.

## Validation and Acceptance

Before the change, a 500 from the API writes no log line, `node apps/api/dist/index.js` can't start and a new route needs no cross-school check. Tests for all three fail first and pass afterwards.

| Test | What it proves |
| --- | --- |
| `describes an error without its text` | Type, code, place and cause of errors from Prisma, Postgres, Redis, Zod, `fetch` and plain values. A phone number, name, password or token in the text, in the stack's first lines or in extra properties never comes through. |
| `stays off without a DSN and in tests` | No request, no Sentry code loaded. With a DSN and a stubbed transport, the exact event is compared field by field. |
| `writes one line per request without private data` | Pattern instead of address, search text missing, refused sign-ins, 500s with a request number, support view. |
| `reports the last failed try of a job once` | All five queues. The first two tries stay quiet. Redis gets no detail. A stuck queue and `action_needed` are reported once. |
| `never lets one school reach another` | Step 2, for every address and every ID input of the running API. |
| `notices a leak and a missing sample` | Two broken addresses make the same check fail by name. |
| `counts sign-in tries per visitor` | Two visitors behind one proxy, a forged header, 100 tries from one address, and no trust in the header outside production. |
| `refuses production without a storage choice` | Missing and unknown drivers, a missing bucket. |
| `follows the repository rules` | Step 3. Each rule also fails on a small wrong example. |
| `reports a broken screen once` (app) | Page error, screen error, an expected API error that is not reported, no DSN, and a screen pattern instead of an address. |
| `sets up a database without superuser rights` | Real Postgres, twice in a row, new passwords, and `app_user` sees no rows without a school. |
| `creates or resets a company admin` | One-time password, forced change, new authenticator, old sessions ended, nothing private in the log. |
| `deploys only by hand from main` and four more in `packages/shared/src/deploy.test.ts` | Triggers, permissions, fixed action versions, no AWS key, no untested commit, no host name in the public log, and a runbook that names only what exists. |
| `a school's first day` and `a version that can't start leaves the old one running` (e2e) | Step 6 on the production images, started by the real server script. |

**Checks by hand in this session:** `pnpm rehearsal up` from a clean checkout. Restart the API during steady requests and see none fail. Deploy a version that can't start and see the old one stay. Search every container's log for the names, numbers and tokens of the end-to-end test.

**By the product owner, with the runbook.** None of it is part of the pull request's evidence: AWS setup, first deployment, web and phone check of the staging address, restoring last night's backup into a new database, and one Sentry test error from the API, the worker and the app.

## Idempotence and Recovery

- M9 adds no migration. Code can be rolled back without touching the database.
- `setup`, `migrate`, `driving-school.sh deploy` and `rehearsal up` can be repeated. `setup` sets the passwords that Secrets Manager holds, so a restored database fits again.
- `rehearsal down` removes only containers, volumes and files that carry its own name. It never touches the development database on port 54329.
- A deployment that fails a check replaces nothing. A version that doesn't start is replaced by the previous one. A migration is not undone, so migrations must also work with the version before them. The runbook says so.
- Deleting the AWS stack keeps files, secrets, logs and a last database snapshot. The runbook removes them on purpose.
- If a step here is half done, `git status` shows it. Return to the last pushed commit and repeat the step.

## Artifacts and Notes

Baseline on `b2c9808` (2026-12-27):

```text
shared 29 passed · integrations 30 · app 78 · db 87 · api 126 · worker 137
```

Route list, recorded from the first line of `buildApp()`:

```text
114 routes: 63 school, 10 admin, 25 support copies, 4 support refusals, 8 sign-in, 2 webhook, 2 public
67 ID inputs on school addresses: 28 in the path, 17 in the query, 22 in the body
```

Security pass over the complete code (Step 3):

| Rule | How it was checked | Result |
| --- | --- | --- |
| Tenant queries only in `withSchool`, `withPlatform` only for admins and schedulers | search, now a test; the cross-school test | holds; the admin sign-in and the nightly list of schools are the only other users |
| One `PrismaClient`, no unsafe raw SQL | search, now a test | holds |
| No migration drops protection | M9 has none; `schema-guard.test.ts` | holds |
| `school_id` never from a request | cross-school test on every address | holds; admin routes name a school on purpose |
| Payments change only by voiding, receipts are never overwritten | search; the trigger `payments_keep_history`; foreign keys refuse a delete | holds; one update, the void |
| No outside call in a transaction | read all 22 calls to Meta, Expo, S3 and the PDF browser | holds; Sentry reports are sent after the transaction as well |
| Money without floats | search | holds; one division, on whole paise |
| No send past the WhatsApp gate | the only two `driver.send` calls | holds |
| No money for trainers | cross-school test on every trainer address | holds |
| New tables | M9 has none | – |
| Settings in `.env.example`, no secret or real number in the repository | now a test over every tracked file | holds |

Fixed in the pass: one shared address for all visitors behind Caddy, local files by default in production, no limit for one visitor who tries many logins, missing security headers, and answers that a browser could keep.

`pnpm audit --prod` names six weaknesses. None is in code that the server runs for a user: `effect` and `mysql2` come with the Prisma command line, which only runs our own migrations. `unzipper` and `uuid` 8 come with `exceljs`. We only write Excel files and never open one. `minimatch` (twice) belongs to Expo's build tools. No compatible fixed version exists for any of them today, so nothing was forced.

Packaging trial in a copy outside the repository:

```text
pnpm deploy                      17 packages are not in the lockfile
frozen, filtered install         api 261 packages, worker 388, none outside the lockfile
node apps/api/dist/index.js      {"status":"ok"}   login: INVALID_CREDENTIALS, as it should
```

Role setup as a user without superuser rights, on Postgres 17:

```text
CREATE DATABASE … OWNER app_owner            ERROR: must be able to SET ROLE "app_owner"
GRANT app_owner TO master WITH SET TRUE …    database, default rights and btree_gist all work
```

## Interfaces and Dependencies

**Functions:** `describeError(error)` and `sentryException(summary)` in `@ds/shared/error-report`; `setting(name, schema)` and `SettingError` in `@ds/shared/settings`; `monitor(service, options)` in `@ds/integrations/monitoring`, returning `{ info, warn, error, flush }`, and `reportCrashes(log)`; `recordEndpoints(app)` and `app.endpoints` in the API; `runJob(queue, job, work)` in the worker; `storageSettings(env)` in `@ds/integrations/storage`; `setupDatabase(options)` in `@ds/db/setup`.

**HTTP:** no new address. Every answer gets `X-Request-Id` and security headers. More than 100 sign-in tries from one address in 15 minutes answer 429 `TOO_MANY_ATTEMPTS`.

**Commands:** `pnpm rehearsal up|broken|down` and `pnpm e2e`. On a server, `sudo driving-school status|admin|check|count|logs|test-report|renew|restart|details`; the same words work after `pnpm rehearsal`. Inside the images: `setup`, `keys` and `admin` (API), `migrate` and `check` (worker).

**Settings.** Existing: `SENTRY_DSN` (API and worker) and `EXPO_PUBLIC_SENTRY_DSN` (app). New: `APP_ENV` and `APP_RELEASE` with `EXPO_PUBLIC_APP_ENV` and `EXPO_PUBLIC_APP_RELEASE`, which name the environment and the version in reports, and `DATABASE_MASTER_SECRET`, which only `setup` uses. All are blank by default. The section "One server in production" of `.env.example` lists what the server script fills in.

**GitHub environment `staging`:** one masked secret, `AWS_ROLE_ARN`, and the rule that only `main` may use it. It holds no AWS key. Everything else comes from AWS (`/driving-school/staging` in Parameter Store).

**Dependencies.** On the approved list: `@sentry/node`, `@sentry/react-native`, `@fastify/helmet` and, for tests, `@playwright/test`. The list names `@sentry/node` for the API only. The worker uses the same code through `@ds/integrations`, so the list gets that line. Development tool: `esbuild`, which is already in the lockfile through Vitest and tsx. No other package is needed.

---

**2026-12-27, after the build.** The plan kept its direction. These details changed: the server script is called `deploy/server/driving-school.sh` and also runs in the rehearsal, so there is one path instead of two. `migrate` and `check` live in the worker image, because it has OpenSSL and the PDF browser. All checks run before anything is replaced. A version is the number of the deployment and the commit. GitHub needs one secret instead of three values.
