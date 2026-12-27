# apps/worker — background jobs

## Queues and jobs

| Job | Trigger | Does |
| --- | --- | --- |
| `receipt.render` | after payment / void commit | HTML → PDF (Playwright Chromium) → storage → mark `receipt_files` ready → queue the receipt message |
| `whatsapp.send` | message row queued, `send_after` reached | re-check the sending gate → call Meta → store `wa_message_id` / status |
| `whatsapp.inbound` | webhook stored | route by `phone_number_id`, match student by phone/BSUID, statuses, STOP handling |
| `whatsapp.connect` | after Embedded Signup | exchange code, subscribe app, register number, create templates |
| `whatsapp.health` | hourly | quality rating, number + template status → `action_needed` + push |
| `push.send` | after commit | check the recipient again → Expo push to every phone with a valid sign-in; delete dead tokens |
| `push.receipts` | every 15 minutes | read what Expo reports later about earlier pushes; delete dead tokens |
| `report.export` | owner taps Export | build xlsx (exceljs) or PDF → storage (24 h) → signed URL |
| `schedule.generate` | 00:30 IST daily (= 19:00 UTC); also on demand per enrollment | flow D in `docs/ARCHITECTURE.md` |
| `subscription.expire` | 00:45 IST daily | mark expired schools |
| `outbox.sweep` | every minute | re-enqueue `messages` / `receipt_files` / exports stuck > 2 min |

## Rules

- **Jobs are idempotent.** Assume any job can run twice or concurrently. Use the row's state as the guard, e.g. `UPDATE messages SET status='sending' WHERE id=$1 AND status='queued' RETURNING *`. If nothing is returned, do nothing.
- A job carries IDs, never full records or secrets. Load the data inside `withSchool(job.data.schoolId, …)`.
- Schedulers may use `withPlatform()` only to list school or enrollment IDs. Each school's work then runs in its own `withSchool()`.
- Retries: 3 attempts, exponential back-off from 30 s. After the last failure, the row becomes `failed`, the job moves to the dead-letter list, and failures that matter to the owner send a push.
- Every processor runs inside `runJob()` (`src/run-job.ts`). It writes one log line, reports the last failed try and keeps the reason out of Redis. Log only through `src/log.ts`, with the fields in `@ds/integrations/monitoring`. Never log a name, a number or an error's text.
- `src/self-check.ts` proves on a server that database, Redis, files and the PDF browser work. Extend it when the worker needs something new. A deployment stops if it fails.
- `send_after`: a lesson message created at 10:00:00 must not go before 10:01:00. Use BullMQ `delay`, and **re-check the row state** when the job runs, because undo may have skipped it.
- Pushes have their own queue (`push`), so a slow answer from Expo never holds up the nightly schedule. A push is sent at least once, always with the event ID as its tag. Never store or log Expo's message text: it can quote a phone's token. Trainer texts must not select money columns.
- Meta calls go through `@ds/integrations/whatsapp` only. In tests and local dev, `WHATSAPP_DRIVER=fake` records calls in memory or the database, and can simulate status webhooks.
- Playwright: launch one browser per worker process and reuse it; use a new page per job, and close it in `finally`. Fonts: bundle Noto Sans (it has ₹) in `apps/worker/assets/fonts`. Receipt HTML must not load remote resources.
- Cron jobs use BullMQ job schedulers with explicit UTC times. Comment the IST equivalent next to each.

## Tests

Call the job handler functions directly with the fakes. No Redis is needed for handler tests; use one Redis-backed test only for the scheduler wiring. Check the PDF by asserting it has pages and that its text contains the receipt number (use `pdf-parse` in tests).
