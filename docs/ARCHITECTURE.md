# Driving School SaaS — System Architecture v3

Dec 7, 2026 · @Sanket

This file is the **source of truth** for what the product does. `docs/DECISIONS.md` records why each choice was made. `docs/BUILD_GUIDE.md` gives the build order. If code and this file disagree, the code is wrong, or this file must be updated in the same change.

## What changed from v2

| # | Change | Why |
| --- | --- | --- |
| 1 | **Each school connects its own WhatsApp number** through Meta's Embedded Signup. We become a Meta *Tech Provider*. This replaces "one company number for all schools". | Meta requires one WhatsApp Business Account and number per business. A shared number sending for many schools risks being blocked. See `docs/RESEARCH_NOTES.md`. |
| 2 | Schools can keep using their existing **WhatsApp Business app** on the same number ("coexistence"). Owners read and reply to students there, so the **in-app inbox moves to phase 2**. | It avoids building a chat client, and owners already know the app. |
| 3 | **Each school pays Meta directly** for its WhatsApp messages. | Tech Providers don't have a credit line, so Meta bills the school. |
| 4 | Tech stack chosen: TypeScript monorepo; Fastify API; PostgreSQL + Prisma; BullMQ workers; one Expo app for Android, iOS and web. | Needed before code can be written. See DECISIONS ADR-001 to ADR-013. |
| 5 | v1 review gaps fixed: `school_id` on every tenant table; a voided receipt is kept as a new file, never an overwrite; undo of the last lesson; capped session generation with clash handling; school holidays; ticking a lesson with no session that day. | Correctness. See ADR-014 to ADR-016. |
| 6 | Students under 18 need guardian details and guardian consent. | India's DPDP Rules require verifiable parental consent from May 2027, and some learners are 16–17. |
| 7 | Create actions (admission, payment) carry a `client_request_id`, so a retry on a weak mobile network can't create duplicates. | Reliability on Indian mobile networks. |
| 8 | Login sessions, push tokens, WhatsApp connection and per-school template status get their own tables (20 tables before report exports). The inbox table is removed for phase 1. | Needed by the new features. |

## Summary and decisions

We are building a multi-tenant SaaS product. Driving-school owners subscribe to it to manage trainers, students, fees and lessons. Students have no app; they receive WhatsApp messages from **their school's own number**. Anything marked *default* can be changed. Record the change in `docs/DECISIONS.md` if you do.

| # | Topic | Decision | What it means for the build |
| --- | --- | --- | --- |
| 1 | Clients | Owner and Trainer = one Expo app on Android, iOS and web. Admin = web only (admin screens in the same app, blocked on native). Student = no app. | One codebase: `apps/app`. |
| 2 | Student progress | A WhatsApp message each time the trainer ticks a lesson; no progress link | No student login or student pages anywhere. |
| 3 | WhatsApp sender | **Each school's own number**, connected through Meta Embedded Signup. We are a Meta Tech Provider. | Per-school WhatsApp account, token and templates. Messages show the school's own name. |
| 4 | Student replies | Arrive at the school's own number. *Default*: the owner reads and replies in the **WhatsApp Business app** (coexistence). The in-app inbox comes in phase 2. | Phase 1 stores inbound messages (for STOP handling and later use) but builds no inbox screen. |
| 5 | Vehicles | Not scheduled | A slot = trainer + time only. |
| 6 | Payments | Recorded only (cash / UPI), no gateway | A payment = amount, mode, optional UPI reference, note. A payment receipt, not a GST invoice. |
| 7 | Courses | Each school sets its own courses and lesson lists; default 25 lessons | A course's lesson list is copied into the enrollment when a student enrolls. |
| 8 | Schedule | A fixed daily slot for the whole course | Daily class sessions are generated from the enrollment's slot. |
| 9 | Reschedule | The trainer phones the student, then records the change in the app. No WhatsApp message is sent. | Moves, cancellations and slot changes update the schedule only. |
| 10 | Absence | Session marked absent; lesson count unchanged | The count only goes up when a lesson is ticked. |
| 11 | School-side users | Owner only (one login per school) | No staff roles in v1. |
| 12 | Trainers | Belong to exactly one school; English UI | `users.school_id` is fixed for trainers. |
| 13 | Receipts | HTML template → Playwright PDF in a background job → S3 → WhatsApp document header | Worker has Chromium. |
| 14 | Database | PostgreSQL + Redis (queue) + S3 (files) | Row-Level Security for tenant isolation. |
| 15 | Business model | Flat subscription (to be confirmed). WhatsApp costs are paid by each school to Meta. | Admin tracks plan status and expiry per school. |
| 16 | Tech stack | TypeScript everywhere: Fastify + Zod API, PostgreSQL + Prisma ORM, BullMQ, Expo Router, pnpm + Turborepo | See ADR-001 to ADR-013 and ADR-019. |
| 17 | Fee reports | Owner sees and exports fee collection monthly, quarterly and yearly | Periods follow the Indian financial year (*default*). Export as Excel (.xlsx) or PDF. |
| 18 | Push notifications | Owner and trainer apps get push notifications through the Expo push service | Covers failed messages, WhatsApp connection problems and schedule changes made by someone else. Browsers get none in phase 1. |
| 19 | Minors | A student under 18 needs a guardian's name, phone and consent before WhatsApp messages are sent | DOB is required at admission. |

## System overview

```mermaid
flowchart LR
  subgraph Clients["apps/app (Expo)"]
    OA[Owner: Android / iOS / web]
    TA[Trainer: Android / iOS / web]
    AW[Admin: web only]
  end
  Clients -->|HTTPS /v1| API[apps/api<br/>Fastify]
  API --> PG[(PostgreSQL<br/>RLS)]
  API --> RQ[(Redis<br/>BullMQ)]
  RQ --> W[apps/worker]
  W --> PG
  W -->|receipts, exports| S3[(S3)]
  W -->|send templates| META[Meta WhatsApp Cloud API<br/>one number per school]
  W -->|push| EXPO[Expo push service]
  META -->|status + inbound webhooks| API
  OWNERPHONE[Owner's WhatsApp Business app] <-->|coexistence: same number| META
```

- The API never calls Meta, renders a PDF or sends a push notification while a user waits.
- In M0 the Expo client displays `API: ok` after the public `GET /health` endpoint confirms PostgreSQL and Redis are reachable. A failed probe returns HTTP 503. The worker processes a Redis-backed heartbeat every 30 seconds.
- When the device loses its network connection, the health screen shows “Offline — will retry”. It checks the API again when connectivity returns.
- Unknown API routes return HTTP 404 with `error.code` set to `NOT_FOUND`, a message and an empty `details` object.
- **Outbox rule.** Every side effect first gets a database row in the same transaction as the change that caused it. The rows are `messages.status = queued`, `receipt_files.render_status = pending`, and so on. After the commit, the API adds a BullMQ job. A sweeper runs every minute and re-queues any row stuck for more than 2 minutes, so a crash between commit and enqueue loses nothing.
- The worker also runs the scheduled jobs: session generation (00:30 IST), subscription expiry (00:45 IST), WhatsApp health check (hourly), push receipts (every 15 minutes) and the outbox sweeper (every minute).

## Roles and permissions

| Role | Uses | Logs in with | Can do | Cannot do |
| --- | --- | --- | --- | --- |
| Admin (our company) | Web | Email + password + TOTP 2FA | Create, suspend and expire schools; set plan and expiry; create owner logins; manage template *definitions*; see each school's WhatsApp connection and template status; see message logs and audit logs across schools; impersonate a school read-only for support | Edit a school's payments or receipts; send WhatsApp messages as a school |
| Owner (one per school) | App + web | Phone or email + password | Full CRUD on trainers, students, courses, enrollments and holidays; record payments and void receipts; view and export fee reports; resend failed messages; see the schedule and reschedule any class; connect WhatsApp; edit school profile, logo, receipt prefix and working days | See other schools; edit or delete an issued receipt (only void it) |
| Trainer | App + web | Phone + password (the owner sets the first one; it must be changed at first login) | See own students and today's schedule; call a student; tick lessons (with undo); mark absences; reschedule own students' classes after calling them | See fees, payments or balances; see other trainers' students; see reports |
| Student | WhatsApp only | No login | Receives messages; can reply to the school's number | Everything else |

- The admin creates the school and owner together. New owners and trainers replace their temporary password on first sign-in. A five-minute, single-use ticket authorizes only that change. Existing accounts follow their stored password-change flag.
- The admin pairs a time-based authenticator on the web and confirms a code before receiving a session. Each later sign-in requires a fresh code. The schools list, provisioning, plan updates and suspension require a verified admin session. Provisioning and plan updates write school-scoped audit entries in the same transaction.
- **Support view (read-only impersonation).** The admin gives a short reason and sees one school's owner screens for at most 30 minutes, including fees and phone numbers. The API serves a read-only copy of every owner route that reads, under `/v1/admin/support/:viewId/owner/…`. Routes that write have no copy, and each request runs in a read-only database transaction. The audit entry that opens the view is also what permits it. The view ends after 30 minutes, when the admin leaves or when they sign out. See ADR-031.
- Passwords instead of OTP in v1, to avoid paying for login messages.
- Deactivating a trainer revokes all their sessions at once. The API checks `is_active` on every request. Their active enrollments must be reassigned first.
- An owner can reassign an active enrollment to an available trainer. Future scheduled classes and unresolved clashes move together. Earlier classes retain their trainer. A clash rolls back the change. Resetting a trainer's password revokes old sessions and device tokens and requires another first-login password change.

## Data model (PostgreSQL)

There are 23 tables. Every tenant table has `school_id uuid NOT NULL`, RLS **enabled and forced**, and the tenant policy. The only exceptions are `users` and `auth_sessions`, where `school_id` is null for admins. Money is stored as integer paise. Times are `timestamptz`, stored in UTC and shown in Asia/Kolkata. A pure calendar date uses `date`.

| Table | Key columns | Notes |
| --- | --- | --- |
| schools | id, name, address, phone_e164, logo_key, receipt_prefix, working_days smallint[] (ISO weekdays, default {1,2,3,4,5,6}), plan_status (trial / active / expired / suspended), plan_expires_at | One row per customer. Expired = read-only. |
| users | id, school_id (null for admins), role (admin / owner / trainer), name, phone_e164 (unique), email (unique), password_hash, is_active, must_change_password, totp_secret_enc, totp_last_step (admins) | Login lookups go through a `SECURITY DEFINER` function, because login happens before any school context exists. |
| auth_sessions | id, user_id, school_id, platform (web / android / ios), refresh_hash, created_at, last_used_at, expires_at, revoked_at | One row per logged-in device. Refresh tokens rotate; reuse of an old token revokes the session. |
| device_tokens | school_id, user_id, session_id (nullable), platform, expo_push_token (unique), app_version, last_seen_at | One phone belongs to whoever signed in on it last. Registering takes the token over from an earlier person, even in another school. Logout deletes tokens linked to that device session. The link also verifies the same user and school. Deactivation and Expo invalid-token responses remove the affected tokens. |
| whatsapp_accounts | school_id (unique), waba_id, phone_number_id (unique), display_phone, display_name, business_token_enc, is_coexistence, status (connecting / connected / action_needed / disconnected), status_reason, quality_rating, connected_at, last_checked_at, generation_id, driver (fake / meta), billing_status (unknown / missing / confirmed), test_passed_at, health_due_at | Filled by the Embedded Signup flow (flow H). `generation_id` names the signup attempt that verified this WABA and number. `connected` requires that assignment, confirmed billing and a passed owner test. The token is encrypted with AES-256-GCM using a key derived from `DATA_ENCRYPTION_KEY`. |
| whatsapp_templates | school_id, name, language, version, meta_template_id, status (pending / approved / rejected / paused / disabled), reject_reason, updated_at | Unique (school_id, name, language). The same 5 definitions are created in every school's account. |
| whatsapp_attempts | school_id, owner_id, session_id, client_request_id, kind (signup / test), stage, generation_id (tests only), state_hash, input_digest, input_enc, claim_id, claimed_at, error_code, created_at, expires_at, completed_at | One Embedded Signup or one owner test. Unique (school_id, client_request_id). `input_enc` holds a code, PIN, token, phrase or reply recipient only while a stage needs it. |
| whatsapp_callbacks | school_id, account_id, generation_id, event_key, kind (message / opt_out / identity / status), status (pending / processed / failed), payload_enc, error_code, created_at, processed_at | One signed webhook event. Unique (school_id, generation_id, event_key). The encrypted payload is erased after processing. A failed event keeps it for recovery. |
| courses | school_id, name, fee_paise, class_minutes (default 30), is_active | |
| course_lessons | school_id, course_id, seq, title | New courses start with the 25 default lessons. |
| students | school_id, name, phone_e164, wa_user_id, wa_waba_id, dob (required), whatsapp_opt_in, opt_in_at, opted_out_at, guardian_name, guardian_phone_e164, guardian_consent_at, address, extra jsonb, archived_at | Unique (school_id, phone_e164). `wa_user_id` holds WhatsApp's business-scoped user ID (BSUID) and `wa_waba_id` the business it belongs to. One identity links to at most one current student. Under 18: guardian fields and `guardian_consent_at` are required before any template is sent. |
| enrollments | school_id, student_id, course_id, trainer_id, fee_paise, discount_paise, lessons_total, slot_start time, slot_minutes, start_date, status (active / completed / cancelled), client_request_id | Fee and lessons are *copied* from the course. Unique (school_id, client_request_id). |
| enrollment_lessons | school_id, enrollment_id, seq, title, completed_at, completed_by, active_tick_id, session_id (nullable) | The student's own checklist. |
| enrollment_slot_changes | school_id, enrollment_id, effective_on, slot_start, changed_by | Latest applicable time replaces the base slot until the next change. |
| push_events | school_id, source_id, recipient_id, kind, status (pending / processing / recorded / skipped / failed), reason, tickets, claimed_at, recorded_at | Push outbox, unique per audit event, recipient and kind. `recorded` means that Expo accepted it. `reason` is a short code for a skip or failure. `tickets` holds Expo's ticket numbers until their receipts are read. |
| class_sessions | school_id, enrollment_id, trainer_id, generated_for date (nullable), starts_at, ends_at, status (scheduled / completed / absent / cancelled / needs_attention), moved_from, reason, cancel_cause (manual / trainer_unavailable / course_completed / holiday), changed_by | Unique (enrollment_id, generated_for) where generated_for is not null, which makes generation idempotent. Moving a session keeps `generated_for`. |
| school_holidays | school_id, date, reason | Unique (school_id, date). Generation skips these dates. |
| payments | school_id, enrollment_id, amount_paise, mode (cash / upi), upi_ref, paid_on date, note, recorded_by, receipt_no, status (valid / void), void_reason, voided_at, client_request_id | Never updated except to void. Unique (school_id, receipt_no) and (school_id, client_request_id). Index (school_id, paid_on). |
| receipt_counters | school_id, fy (e.g. `2026-27`), last_no | Gap-free numbers per school per financial year. |
| receipt_files | school_id, payment_id, kind (original / void), pdf_key, sha256, render_status (pending / ready / failed), render_input, logo_key, claim_id, claimed_at, created_at | A void creates a **new** row and file. The original is never overwritten. |
| report_exports | school_id, requested_by, client_request_id, view, period, format, status, created_at, claim_id, claimed_at, as_of, published_at, expires_at, deleted_at, file_key, sha256, version_id | Owner export outbox. Unique request per school. A composite foreign key enforces a requester from the same school. |
| messages | school_id, student_id, direction (in / out), kind (template / text / system), template_name, params jsonb, body, related_type, related_id, idempotency_key (unique), wa_message_id, wa_user_id, status (queued / skipped / sent / delivered / read / failed), skip_reason, error_code, send_after, generation_id, recipient_digest, template_version, attempt_no, retry_of_id, client_request_id, claim_id, claimed_at, dispatch_started_at, uncertain_at | Every WhatsApp message in either direction. Outbound rows are the outbox. Only `m7_tick`, `m7_payment`, `m7_admission` and `m7_owner_test` rows can be sent. A resend is a new row linked to the failed one, with at most one successor per attempt. |
| audit_log | school_id, actor_id, action, entity, entity_id, before jsonb, after jsonb, at | Every create, update, void and delete on students, enrollments, class_sessions, payments, holidays and whatsapp_accounts. Also plan changes, including the nightly expiry, and the start and end of each support view with its reason. |

### Rules the schema enforces

- **Transaction connections.** The Prisma PostgreSQL adapter uses pg pipelining for independent relation reads issued together on one connection (ADR-026). Await tenant setup before any tenant queries and await dependent reads and writes in order.
- **Tenant isolation.** The API connects as `app_user`. Every request that touches tenant data runs inside `withSchool(schoolId, tx => …)`. This opens a Prisma interactive transaction and runs `select set_config('app.school_id', $1, true)`. Each tenant table has the following (hand-written SQL in its Prisma migration):

  ```sql
  ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
  ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON <t> TO app_user
    USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid)
    WITH CHECK (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
  CREATE POLICY platform_access ON <t> TO app_admin USING (true) WITH CHECK (true);
  ```

  - If the setting is missing, the comparison is null, so **no rows are visible**: the check fails closed.
  - `app_admin` is a separate login role, used only by admin routes and by job schedulers that list schools.
  - Neither role has `BYPASSRLS`, which also keeps this working on AWS RDS.
  - The tenant key on the root `schools` table is its primary key `id`. The other 22 tables use `school_id`.
  - Before a school is known, `auth_find_user(text)` returns the authentication fields for an exact email or phone. Its owner has a select policy on `users` limited to that transaction-local lookup value. The function restores the previous value before returning. See ADR-020.
  - A phone's push token is unique across schools, but one school can't see another's row. `device_token_release(text)` deletes the row with exactly that token and returns nothing. It uses the same pattern on `device_tokens`. See ADR-030.
  - A WhatsApp callback also arrives before a school is known. After its signature is verified, `whatsapp_find_school(text)` returns the school that owns an exact, verified phone number ID and nothing else. It uses the same pattern on `whatsapp_accounts`. See ADR-029.
  - A platform auth session can reference only an admin user. School sessions also require a matching school/user pair. An audit event preserves its actor ID after deletion and verifies at write time that the actor belongs to the school or is a platform admin. Automated events may have a null actor.
- **Cross-tenant references are impossible.** Child tables use composite foreign keys, e.g. `FOREIGN KEY (school_id, enrollment_id) REFERENCES enrollments (school_id, id)`. Every parent therefore has `UNIQUE (school_id, id)`.
- **Balance is always calculated, never stored:** `fee_paise − discount_paise − sum(valid payments)`. The API refuses a payment larger than the balance and any amount ≤ 0.
- **Receipt numbers** are taken in the same transaction as the payment:

  ```sql
  INSERT INTO receipt_counters (school_id, fy, last_no) VALUES ($1, $2, 1)
  ON CONFLICT (school_id, fy) DO UPDATE SET last_no = receipt_counters.last_no + 1
  RETURNING last_no;
  ```

  The result is formatted as `PREFIX/2026-27/0001`. The Indian financial year runs from 1 April to 31 March, and the FY comes from `paid_on`.
- **No trainer double-booking:**

  ```sql
  CREATE EXTENSION IF NOT EXISTS btree_gist;
  ALTER TABLE class_sessions ADD CONSTRAINT no_trainer_overlap
    EXCLUDE USING gist (trainer_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
    WHERE (status IN ('scheduled', 'completed'));
  ```

- **Deleting a student with payments archives them** (`archived_at`). Even a voided payment counts as history. Archive cancels active enrollments and upcoming classes and retains payment and receipt records. The owner confirms permanent deletion for a student without payments. Capture enrollment and class deletion audits before the cascade.
- **Idempotency.**
  - `messages.idempotency_key` is unique, e.g. `lesson:<tickId>`, `receipt:<payment_id>` or `course_completed:<tickId>`.
  - `client_request_id` (a UUID the app creates once per form submission) is unique per school on enrollments, payments, exports, WhatsApp attempts and message resends. A repeated request returns the original result.

## Key flows

On student edits, changing the normalized student phone clears WhatsApp permission unless explicitly reconfirmed. Changing guardian name or normalized number requires fresh guardian confirmation for a minor. Existing opt-outs remain in force.

### A. Admission with first payment

M3 implements admission without payment or outbound events. Its owner form uses the server's Kolkata date to require a date of birth and, through age 17, a guardian name, phone and consent even without WhatsApp opt-in. A school-scoped `clientRequestId` returns the same student and enrollment IDs on retry (201 for creation, 200 for replay). On an uncertain result, the open form retries the exact in-memory submission and UUID even if refreshed availability no longer lists that slot. Course fee, class length and ordered titles are copied at admission. Changes to the course apply to future admissions. Before permanent deletion, the school's audit log retains the request UUID and original response IDs only. A delayed retry returns those IDs without restoring the deleted records. M5 adds optional first payment and its receipt inside the admission transaction. The trainer assignment stays free of financial details.

Each event creates exactly one message row in its own transaction. Admissions without a payment use `m7_admission`, payments use `m7_payment` and lesson ticks use `m7_tick`. The row keeps the recipient, sender and template version of that moment. Rows from M4 and M5 (`m4_tick`, `m5_payment` and `m5_admission`) stay as history and are never sent, even after a school connects.

1. The owner fills one form: student details, DOB, the WhatsApp consent checkbox, course (fee and lesson count fill in; a discount can be entered), trainer, start date and daily slot.
   - For a student under 18, guardian name, guardian phone and a guardian-consent checkbox are also required.
   - The slot picker only shows that trainer's free times.
   - The first payment (amount + cash/UPI) is optional.
2. The API runs **one transaction**:
   - It creates the student and the enrollment, and copies the lesson list.
   - If there is a payment, it inserts it with the next receipt number and a `receipt_files` row (`pending`).
   - It generates sessions (flow D). The overlap constraint rejects a clash, which is returned as a clear error.
   - It inserts the `admission_receipt` message row (`queued`) and writes audit rows.
3. After the commit it adds a `receipt.render` job, a push to the trainer ("New student: Ravi, daily 7:00 AM from 8 Dec"), and returns.
4. The worker renders the receipt HTML: logo, address, receipt number, student, course, amount, amount in words in Indian numbering (lakh/crore), mode, total fee, paid so far and balance. Playwright prints it to PDF. The file goes to S3 at `schools/{school_id}/receipts/{fy}/{receipt_no}.pdf`, and its sha256 is stored.
5. Only the worker that publishes the original PDF releases the receipt message. The `whatsapp.send` job checks the file's identity and digest and signs that exact version for 1 hour. Under the school lock it then checks the consent gate, plan, connection, sender, unchanged phone, approved template, stored STOP messages and the payment itself. It saves a dispatch marker in the same transaction and calls Meta once. If there was no payment, `admission_welcome` goes out right after the commit without a header.
6. Meta's answer and status webhooks update the message row.
   - A definite temporary refusal is tried 3 times with back-off. After that, or after a permanent refusal, the message is `failed`, the owner gets one push and the receipt shows **Resend**.
   - A lost answer is *uncertain*. We never repeat it, because the student may already have the message. The owner sees it, and a later status webhook settles it.
   - A receipt whose PDF can't be created or verified is `failed`. It is never sent as text only.
   - **Resend** is offered for the latest attempt only, after a definite failure. The event must still stand: a valid payment with a ready original PDF, a lesson that is still ticked or an enrollment that isn't cancelled. The consent gate, plan and connection must allow it. It adds a new message row with the next attempt number, today's phone number and the current sender. The failed row stays unchanged, and repeating a request ID returns the same attempt. An uncertain message can't be resent.
7. **No consent, opted out, under 18 without guardian consent, or WhatsApp not connected:** the message row is `skipped` with a `skip_reason`. The receipt is still generated, and the owner can download or share it.

### B. Later payment

The owner opens **Students → student profile → Record payment**. The screen shows fee, discount, paid and due. Record cash or UPI, optionally with a UPI reference and a private note. The default is today in Kolkata. Earlier dates are valid. Reject future dates, non-positive amounts and anything above the live balance. Hold the school and enrollment locks in that order and use the payment date for the FY. Prefix changes take effect on subsequent receipts without restarting numbering. Active and completed enrollments are payable until archive.

An exact replay of the same UUID returns 200 and the original identifiers even after settlement or void. Changed terms, origin or enrollment return 409. The optional first payment shares the admission UUID. A retry cannot change its presence, course or discount. The owner retries an uncertain submission explicitly from the same open form. Reconnecting never initiates a payment.

Home sums valid payments for the day and month to date by paid date, including historical payments for archived students. Outstanding sums the live balance of each active or completed enrollment for unarchived students exactly once. A void removes the amount from its original collection period.

At issue time save the school, address, private logo reference, student, course and totals after this payment. Keep referenced logos through Settings changes. The PDF excludes private notes. An owner can download a ready original or VOID PDF from **Payments and receipts** on the web or open the native share sheet. Read-only schools retain access. The local driver returns a bounded private file. S3 uses a one-hour attachment URL for the exact verified version. Legacy pending files without verified inputs display **Historical receipt unavailable**. A ready original stays downloadable. If the original inputs are missing, warn the owner before reversal that the VOID PDF cannot be printed.

The `receipts` queue runs `receipt.render` after commit. Claim pending inputs by token and timestamp and perform rendering and storage outside the transaction. Publish once with identity and content digests. On retry adopt only verified bytes. An older attempt cannot finalize a newer claim. The worker scans at startup and every minute, recovering missing jobs and claims older than two minutes. It restores the scheduler after Redis loss. After three attempts with exponential backoff starting at 30 seconds, retain the failed job and record an owner-only fake alert. See ADR-027.

### C. Void a wrong receipt

1. The owner taps **Void** and enters a reason. The payment becomes `void`, the balance is recalculated, and an audit row is written. This irreversible correction is also available after archive. A matching repeat returns the same VOID file. A different reason is refused. A receipt message that has not been handed to Meta is skipped (`payment_voided`).
2. A new `receipt_files` row (`kind = void`) is rendered with a VOID watermark and saved as `…/{receipt_no}-void.pdf`. The original file and hash stay untouched. The copy shows the original figures, reversal time and reason, even if the original had yet to render. Nothing is sent to the student by default.
3. The owner records the correct payment, which gets a new number.

### D. Daily schedule

Owner availability uses 15-minute start increments for classes that end by local midnight. Evaluate the first seven eligible working dates on or after the enrollment start and today, capped by lesson count. The picker excludes elapsed starts and checks every proposed interval, projecting remaining daily commitments when necessary. A class can begin exactly when another ends. Recheck under the school write lock. A stale admission slot returns HTTP 409 `SLOT_TAKEN` without creating a student. Later regeneration can flag a conflict as `needs_attention`. See ADR-022.

**In one sentence:** each student has the same class time every working day. The system keeps the next 7 working days booked, but never more sessions than the lessons left, and stops when the last lesson is ticked.

1. **When it runs.** Generation runs at admission, every night at 00:30 IST for every active enrollment, and right after a holiday is added or a slot is changed.
2. **How many sessions.** `remaining = lessons_total − ticked lessons − future scheduled sessions`. It creates up to `remaining` sessions, on working days that aren't holidays, within the next 7 working days, at the enrollment's slot. Each one gets `generated_for = that date`. The unique index makes a re-run harmless.
3. **Clash.** If a generated session clashes with another session of the same trainer (usually a one-day move), the generator inserts it with status `needs_attention` instead. That status is outside the overlap constraint and consumes no lesson capacity. Continue filling eligible dates until the scheduled cap or window is reached. Reassignment preserves unresolved markers when scheduled bookings already fill the cap. The owner sees it on Home and resolves it by moving or cancelling the class.
4. **Absence.** A missed class doesn't count as a lesson. The course simply runs one day longer.
5. **Completion.** When the last lesson is ticked, future sessions are cancelled with `cancel_cause = course_completed` (flow E).

**Example.** Ravi joins a 25-lesson course on Mon 8 Dec, daily at 7:00 AM with Suresh. The school works Monday to Saturday.

| When | What happens | Lessons done |
| --- | --- | --- |
| Admission | Sessions created for Mon 8 to Mon 15 (7 working days, Sunday skipped) | 0 |
| Mon 8 | Lesson 1 ticked | 1 |
| Tue 9 | Ravi absent | 1 |
| Each night | The window rolls forward one working day | — |
| Near the end | With 3 lessons left and 3 sessions scheduled, nothing new is created | 22 |
| Lesson 25 ticked | Enrollment completed; any later sessions cancelled | 25 |

### E. Lesson tick

The trainer or an owner using the explicit checklist override can undo only their own tick before its 60-second deadline. Confirm additional lessons in one class or on the same unscheduled day. Preserve one-off moves across daily time changes. Owners can regenerate from student details and move or cancel clashes from Home. A lesson message is sent only while its tick still stands. Undoing an earlier lesson after the last one also cancels the course message.

1. The trainer taps a student in Today. The checklist opens with the next unticked lesson highlighted.
2. **Tick.** The API sets `completed_at` and `completed_by`. If the student has a session today, it is marked completed and linked through `session_id`. If not, the lesson is still recorded with `session_id = null` (an extra class).
   - The `lesson_completed` message row is created with `send_after = now + 60 s`.
   - The **Undo** bar uses the deadline in the tick response immediately, even if the checklist is still refreshing. A temporary read failure keeps Undo available. Loss of access hides it.
3. **Undo** within 60 s clears the tick, returns the session to `scheduled` when its final linked tick is removed, and marks the message `skipped` (`skip_reason = undone`). An owner can reverse their own tick after reassignment. A restored future class follows the new trainer, with a clash sent to `needs_attention`. Earlier classes keep their original trainer. The former trainer loses access on reassignment.
4. Ticking a second lesson in the same class asks for confirmation. Lessons can be ticked out of order.
5. **Last lesson.**
   - The enrollment is marked completed.
   - Future sessions are cancelled with `cancel_cause = course_completed`.
   - `course_completed` is queued, also with `send_after = now + 60 s`. It states the balance due at the moment it is sent.
   - **Undo of the last lesson** reverses all of this: the enrollment goes back to active, the sessions cancelled for completion go back to scheduled, and both messages are skipped.

### F. Absence

The trainer taps **Absent**. The session becomes `absent`, and the lesson count doesn't change. No message is sent.

### G. Reschedule (trainer calls the student)

1. **Call.** The trainer taps **Call**, which opens the dialler (`tel:` link). On the web, the number is shown with a click-to-call link.
2. **Record.** The trainer picks one of three options:
   - **Move this class:** pick a new date and time from the free slots. `moved_from` keeps the old time.
   - **Cancel this class:** pick a reason. This sets `cancel_cause = trainer_unavailable` or `manual`.
   - **Change daily time:** pick a new slot and the date it starts. The app sends the current daily time for that date as `expectedSlot`. The API rejects a stale choice. Regenerate automatic bookings from that date until the next dated change, preserving agreed moves.
3. The change is saved with `changed_by` and an audit row. **No WhatsApp message is sent.** The confirmation says: "No message will be sent. Make sure you've told the student."
4. The owner can do the same for any trainer. When the owner changes a trainer's class, that trainer gets a push.

### H. Connect WhatsApp (once per school)

1. The owner opens **Settings → WhatsApp → Connect**. This runs on the web, because it needs Meta's JavaScript SDK popup. In the app, the button opens the web page in the browser. The API starts a signup attempt that is valid for 30 minutes and belongs to this owner, web session and school. Only the same session on the app's own origin can complete it.
2. Meta's **Embedded Signup** runs:
   - The owner logs in with Facebook and picks or creates their business portfolio.
   - *Default:* they choose **"Connect my existing WhatsApp Business app"** (coexistence) and confirm with the code shown in their app.
   - Otherwise they register a new number that is not on WhatsApp.
   - The display name is the school's name.
3. The browser receives `code`, `waba_id` and `phone_number_id`. The API stores them encrypted and returns at once. The `whatsapp.connect` job then:
   - exchanges the code for a business token (server-side, using the app secret);
   - checks the token's app and permissions, the WABA, and that the number belongs to it. Only then does it bind them to the school, encrypt the token and set the status to `connecting`. A number that another school uses is refused, and a working connection stays in place until this point;
   - subscribes our app to the school's WhatsApp account webhooks;
   - registers the number (new numbers only);
   - creates the 5 templates in that account.

   Each finished stage is saved, so a retry carries on from there. If the one-time code was spent before a token was saved, the owner connects again.
4. A checklist on the screen shows three items:
   - *Templates approved*, which the worker polls.
   - *Payment method added in Meta*, with a link to WhatsApp Manager in Meta Business Suite. Tech Provider clients pay Meta directly.
   - *Owner test*. The screen shows a phrase that is valid for ten minutes. The owner sends it to the school's number from a different WhatsApp account. We answer that sender with one fixed message, and its delivered or read status passes the test. No student template is needed or allowed before the account is connected.
   When all three pass and the number is healthy, the status becomes `connected`.
5. **Until `connected`, outbound messages are `skipped`** (`skip_reason = whatsapp_not_connected`), not held back. Stale lesson messages are worse than none. Connecting later never releases them.
6. An hourly health check reads the quality rating, number status, billing and template status. Problems set `action_needed`, push the owner once per change, and show on Admin. A check that can't reach Meta changes nothing. When the problem is fixed, the next check restores the connection. The test stays passed for the same number.

### I. Inbound messages and opt-out

1. Meta's webhook arrives at `POST /v1/webhooks/whatsapp`. The `X-Hub-Signature-256` HMAC is verified over the raw body with the app secret. The payload is split by school and event, each event is stored once and encrypted, and we return 200 at once. Processing happens in a job.
2. `metadata.phone_number_id` identifies the school, and the entry must name the same WABA. The student is matched by phone number or by `wa_user_id` (BSUID). The phone number may be missing for users who adopt WhatsApp usernames, so we store the BSUID whenever we see it and handle the `user_changed_user_id` system webhook. If the phone and the BSUID point to different people, the event is kept for review and nothing is sent to those students until the owner corrects the phone number.
3. Status updates change `messages.status`. They match our message ID or Meta's, for the same sender only. A late failure never undoes delivered or read.
4. A text equal to STOP, UNSUBSCRIBE or "बंद" (case- and space-insensitive) sets `opted_out_at`. No further templates go to that student at this school. A stored STOP blocks sending even before its job has run, and editing the profile does not lift it. The owner sees an "Opted out" badge.
5. Other inbound text is stored (`direction = in`). The owner reads and replies in their **WhatsApp Business app**. There is no in-app inbox in phase 1. Messages the owner sends from that app are never treated as student replies.

### J. Subscription expiry

The last usable day ends at the following midnight in Asia/Kolkata. The API checks the cutoff on each school write, including for an already signed-in user. Explicit expiry and suspension also block writes. A job at 00:45 IST marks a trial or active school as expired once the cutoff has passed and writes an audit entry. It only records what already holds, so a late run changes nothing for the school. An expired school can log in and view and export everything, but can't write, and no messages or pushes are sent. A banner on every owner screen says why the school is read-only, since when, what still works and to contact us. A trainer sees only that the school is read-only and to ask the owner. Buttons that save are switched off, and the API refuses the change in any case. The Admin reactivates it by extending the expiry date. A suspended school requires an explicit change of status. Auth operations and authorized exports remain available.

### K. Fee collection report

Open **Home → Fee collection**. Default to the current Kolkata month. Show all dates or months in order, including zeroes. A receipt counts once regardless of PDF availability or later student archive. Group by course ID and display current names. Keep separate Valid and Voided lists with 25 rows per page. A reversal changes the original paid period. Only the valid group contributes to any collection amount or count. Exclude private notes, UPI references, reversal reasons and student contact details.

Use one consistent database snapshot per response or export. A file shows when the worker read the data. A new export includes subsequent corrections. The owner can export while the school is read-only. Generate files after commit. Local downloads require authenticated access and S3 attachments use a fresh link for at most one hour, capped by remaining file life. Access ends 24 hours after publication. Sweep expired files every minute and retry deletion on failure. Keep receipt files untouched. See ADR-028.

1. The owner picks **Monthly**, **Quarterly** or **Yearly**, then the period.
2. Periods follow the Indian financial year:
   - Q1 is Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec and Q4 Jan–Mar.
   - The year runs Apr–Mar.
   - Breakdown rows: by day (monthly view), or by month (quarterly and yearly views).
3. The report shows total collected, the cash/UPI split, the number of receipts, the breakdown rows, a split by course, and the receipts list. Voided receipts are listed separately and excluded from totals.
4. Only `valid` payments with `paid_on` inside the period count.
5. **Export** the full period to Excel (Summary and Receipts sheets) or PDF. A `report.export` job saves the file under `schools/{school_id}/exports/`. When ready, the owner can download it on web or share it in the native app. Exports over 25,000 payments including voids or 16 MiB fail without truncation. Owners can still page through the report or export a shorter period.

```sql
SELECT date_trunc('month', paid_on)::date AS bucket, mode,
       count(*) AS receipts, sum(amount_paise)::bigint AS collected_paise
FROM payments
WHERE status = 'valid' AND paid_on >= $1 AND paid_on < $2
GROUP BY 1, 2 ORDER BY 1;   -- RLS adds the school filter
```

### L. Holidays

Working-day changes and holidays take effect prospectively. Reconcile future classes under the school lock. Retain each cancelled generated row because it still owns its original date. When a day reopens, reuse eligible rows and release automatic bookings beyond the new window or lesson cap. Preserve manual cancellations, completed and absent classes, and deliberate moves. Use `holiday` for calendar cancellations and record whether the reason was a holiday, a closed weekday or a window adjustment. Adding or removing a holiday in M3 has no notification side effects.

The owner adds a holiday date with a reason (e.g. Diwali). `scheduled` sessions on that date are cancelled with `cancel_cause = holiday`, generation tops up the window again, and affected trainers get a push. Removing a holiday regenerates sessions for that date.

## WhatsApp design

- **Model.** We register as a Meta **Tech Provider**. Each school connects its own WhatsApp account through Embedded Signup, and we act for it with a business token scoped to that school.
  - Meta's onboarding limit is low until our company completes business verification, App Review and access verification. After that, it rises to 200 new businesses per 7 days.
  - Each school adds its own payment method in Meta and is billed by Meta.
- **Coexistence (default).** The school keeps its WhatsApp Business app on the same number. Messages the owner sends from the app stay free; messages we send through the Cloud API are charged by Meta. The app must be opened at least once every 13 days, or the connection lapses.
- **Templates.** There are 5 **Utility** templates, created automatically in each school's account. The sender is the school, so bodies don't repeat the school name.

| Template | Sent when | Header | Body (draft; variables in braces) |
| --- | --- | --- | --- |
| admission_receipt | Admission with a payment | PDF receipt | Hi {student}, welcome! We received ₹{amount} ({mode}) for {course}. Receipt {receipt_no}. Balance: ₹{balance}. Your class: daily at {slot_time} from {start_date} with {trainer}. |
| admission_welcome | Admission with no payment | none | Hi {student}, welcome! You are enrolled in {course}. Your class: daily at {slot_time} from {start_date} with {trainer}. Fee due: ₹{balance}. |
| payment_receipt | A later payment | PDF receipt | Hi {student}, we received ₹{amount} ({mode}). Receipt {receipt_no}. Total paid ₹{paid} of ₹{fee}. Balance: ₹{balance}. |
| lesson_completed | Lesson ticked (after 60 s) | none | Hi {student}, lesson {done} of {total}, "{lesson_title}", is complete. {remaining} lessons to go. |
| course_completed | Last lesson ticked (after 60 s) | none | Congratulations {student}! You have completed all {total} lessons. Fee status: {fee_status}. |

- **Rules.**
  - Utility, never marketing: no offers, discounts or referral asks, or Meta re-categorises the template as marketing.
  - Send only if `whatsapp_opt_in`, no `opted_out_at`, guardian consent for under-18s, and the school's account is `connected`.
  - Template names are versioned. To change wording, create `lesson_completed_v2`, wait for approval, then switch.
- **Cost (paid by the school).**
  - Meta charges per delivered template message. From 1 Oct 2026, utility templates are charged even inside the 24-hour window.
  - Published India utility rates are about ₹0.115–0.145 per message, plus 18% GST. Check Meta's INR rate card before quoting it to schools.
  - About 28 messages per student comes to roughly ₹4–5 per student.

## Screens

### Trainer (app + web, mobile-first)

1. **Today**: a timeline of today's classes. Each card shows the time, the student, "Lesson 8 of 25" with a progress bar, **Call**, **Tick lesson** and **Absent**. Finished classes turn grey.
2. **Student checklist**: numbered lessons, ticked ones with their date, the next one highlighted. One tap ticks, then the 60 s Undo bar appears.
3. **Reschedule**: **Call student**, then *Move this class* / *Cancel this class* / *Change daily time*, with free slots only. The confirmation says no message is sent.
4. **My students**: active students with progress, sorted by slot time.

Design rules: buttons at least 48 px tall, at most 2 taps to tick, no fee data anywhere, high contrast for sunlight.

### Owner (app + web)

Owner lists load 25 records at a time on demand. Student search waits 300 ms after typing, and the student list renders visible rows in a virtualized list. M3 Home links to Students, Trainers, Schedule, Courses and Settings. The name edit keeps the M2 profile contract. Settings saves only edited fields and refreshes the form from the saved school. Settings adds the address, phone, private PNG or JPEG logo (512 KiB, up to 4096 px per side), prefix, working days and holidays. After an upload failure, a school-scoped read checks the current key before removing an unpublished file, including when a plan expires during upload. The local driver stores logos privately and authenticated owners can read only their own school's logo. Schedule supports a day/week grid on wide screens and a navigable day list on phones. The full screen descriptions below also include later milestones. M4 adds class actions, checklist overrides, nightly generation and fake notification events. M5 adds collection tiles, payments, issuing receipts and irreversible voids. M6 adds fee reports, web downloads and native sharing. M7 adds the WhatsApp connection, dated message history with readable reasons, delivery status beside each payment and Resend. M8 adds the read-only banner and, in the mobile app, notifications: a card that explains them and a switch in Settings. Receipt downloads work without it.

1. **Home**: today's classes, today's and this month's collection, total balance due, failed messages, sessions that need attention, and WhatsApp connection status. Failed messages cover the last 30 days, count each event once and link to the student. Archived students and those who can't be messaged are left out.
2. **Students**: search and filters (course, trainer, status, balance due). **Add student** opens the admission form.
3. **Student profile**: details, guardian (if under 18), consent status, enrollment, checklist (read-only with an override), payments with receipt status (Sent / Delivered / Failed / Skipped, Resend, Download/Share, Void), message history, **Call**.
4. **Trainers**: add, edit, deactivate, reset password; each trainer's schedule.
5. **Schedule**: a day/week grid on wide screens and a day list on a phone. Move, cancel or change time for any class.
6. **Courses**: fee, class length, editable lesson list.
7. **Fee collection** lets owners pick a month, financial quarter or financial year. Show valid totals, cash and UPI, course and time breakdowns, separate Valid and Voided lists, and Excel and PDF exports.
8. **Settings**: school profile, logo, receipt prefix, working days, **holidays**, **WhatsApp connection**, notifications. Meta's sign-up runs on the web page only, and its script loads after the owner chooses to connect. The mobile app opens that page in the browser without any credential in the address. A signed-out owner signs in there and continues.

### Admin (web only)

1. **Schools**: create a school and owner login together, set plan and the last usable date, suspend or reactivate. The list shows each school's WhatsApp status. M2 owners can edit the school name from Home.
2. **School detail**: usage in counts (trainers, students, lessons, receipts, messages, phones with notifications, failed pushes, last activity), WhatsApp connection, quality rating, template status, read-only impersonation.
3. **Templates**: the template definitions and their status in every school. The wording is part of the code. Changing it needs a new version and Meta's approval.
4. **Messages**: delivery log and failures across schools. It shows the school, time, message type, status, reason and attempt, never the student, the number or the text. **Failed jobs** lists the dead-letter jobs with their IDs. It is view-only: the record behind a job already says that it failed, and a WhatsApp message must never be repeated blindly.
5. **Audit log**: search by school, user and entity. Values that look like a secret are hidden before an entry leaves the server.

A page about one school reads through `withSchool`, so row security limits it to that school. Lists across schools use `withPlatform` with named columns. Admin answers are never cached and never contain a token, hash or provider ID.

## Security, reliability and operations

| Area | Decision |
| --- | --- |
| Tenant isolation | RLS forced on every tenant table; `withSchool()` everywhere; `school_id` only from the auth token; composite foreign keys; an automated cross-tenant test for every table. Another one takes the list of endpoints from the running API, so a new endpoint without a sample request fails the build. |
| Auth | Argon2id password hashes. 15-minute JWT access token. Rotating refresh token stored hashed in `auth_sessions`: httpOnly, Secure, SameSite=Lax cookie on the web; Keychain/Keystore via `expo-secure-store` in the app. Five login tries per normalized identifier and IP per 15 minutes, and 100 per IP. Other authenticated operations have a 300/min per-user limit. Web admin cookies are scoped to `/v1/admin/auth` and school cookies to `/v1/auth`. Each session expires after 30 days. A password change revokes prior sessions. Admin TOTP secrets use AES-256-GCM. See ADR-021. |
| Secrets | AWS Secrets Manager in production, where the server creates and renews them by itself; `.env` locally (never committed). Per-school Meta tokens, signup codes and stored webhook events are encrypted at rest and erased when no longer needed. |
| Personal data (DPDP) | The school is the *data fiduciary* and we are its *data processor*: say so in the Terms and the data-processing agreement. Collect only what the forms need. Record consent and guardian consent. Let the owner delete a student with no payments. Follow chapter 7 of `docs/RUNBOOK.md` after a breach. Core DPDP obligations apply from 13 May 2027. |
| Files | Private encrypted S3 bucket with versioning for receipts and exports. Signed URLs last at most one hour. Exports expire after 24 hours and cleanup removes the exact stored version. |
| Webhooks | Verify `X-Hub-Signature-256` over the exact bytes before parsing; store each event once per school and sender; respond 200 quickly; process in a job. |
| Jobs | Idempotent; 3 retries with exponential back-off; dead-letter list on Admin; outbox sweeper. |
| Push | Expo push service; remove invalid tokens; never put fee amounts in a trainer's notification. A push names the student, date and time, or what needs attention. It has no amount, phone number or reason. It goes only to phones with a valid sign-in, and the recipient is checked again just before sending. The app opens the screen that belongs to the kind of push, never an address from it. See ADR-030. |
| App releases | One versioned API (`/v1`). Each app sends `X-App-Version` on application calls. A missing, malformed or below-minimum release version receives `426` and “Please update”. The public health probe and CORS preflights remain accessible. EAS Build and EAS Submit. Back up signing credentials. |
| Time | UTC in the database; Asia/Kolkata for display and date logic; all "today" logic goes through one clock helper that tests can control. |
| Backups | RDS automated backups with point-in-time recovery (7 days). Practise a restore every three months with `docs/RUNBOOK.md`. |
| Monitoring | Sentry for API, worker and app; reports on waiting queues, dead letters and WhatsApp `action_needed`. One log line per request and job in CloudWatch for 400 days, with IDs and IP but without names, phone numbers, tokens or error texts. An email when an error appears, the worker goes silent, the database gets full or the budget runs out. See ADR-032. |
| Hosting | AWS Mumbai (ap-south-1). Pilot: RDS PostgreSQL in a private network, S3, and one EC2 running API + worker + Redis with Docker Compose behind Caddy, which also handles TLS and serves the web build. One template (`deploy/aws.yaml`) creates it all. A person deploys tested code from `main` with a button on GitHub, and the server goes back by itself if a version doesn't start. See ADR-033 and `docs/RUNBOOK.md`. Move to ECS when needed. |

## Phase 1 scope and open decisions

| In phase 1 | Phase 2 or later |
| --- | --- |
| Admin: schools, owners, plans, template definitions, per-school WhatsApp status, message log, audit | Automatic subscription billing; online fee collection |
| Owner: trainers, courses, students (with guardian consent), enrollments, payments, receipts, schedule, holidays, fee reports, WhatsApp connect | In-app inbox; staff roles; branches |
| Trainer: Today, tick + undo, absent, call + reschedule, my students | Offline ticking |
| One Expo app on Android, iOS and web; push notifications | Regional languages; OTP login |
| 5 utility templates per school (admission has two variants), delivery tracking, resend | `class_missed`, fee reminders, optional reschedule message |
| PDF receipts, void, Excel/PDF fee exports | GST invoices; charts |

**Open decisions** (none block milestones M0–M6):

- [x] Per-school WhatsApp model confirmed on 2026-12-25 (ADR-009 and ADR-029).
- [ ] Tech Provider directly, or a Multi-Partner Solution with an Indian Solution Partner whose credit line spares schools from adding a card in Meta.
- [ ] iOS in the first release, or Android + web first.
- [ ] Fee report periods: financial year (default) or calendar year.
- [ ] Subscription price.
- [ ] Data retention periods for students and receipts (take legal advice).
- [ ] Whether any pilot school needs GST invoices.
- [ ] Branches per school (would add `branch_id`).
