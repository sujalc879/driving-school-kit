import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { tenantTables } from "./tables.js";

const db = new Client({
  connectionString: process.env.TEST_DATABASE_URL,
  connectionTimeoutMillis: 5_000,
});
beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
  await db.connect();
  const identity = await db.query("SELECT current_user, current_database()");
  expect(identity.rows[0]).toEqual({
    current_user: "app_user",
    current_database: "driving_school_test",
  });
});
afterAll(async () => db.end());

it("finds a leading-plus email through the exact pre-login lookup", async () => {
  const schoolId = randomUUID();
  const userId = randomUUID();
  const email = `+owner-${userId}@example.test`;
  await db.query("BEGIN");
  try {
    await db.query("SELECT set_config('app.school_id', $1, true)", [schoolId]);
    await db.query(
      "INSERT INTO schools (id, name, receipt_prefix) VALUES ($1, 'Email test', 'TEST')",
      [schoolId],
    );
    await db.query(
      "INSERT INTO users (id, school_id, role, name, email, password_hash) VALUES ($1, $2, 'owner', 'Owner', $3, 'test-fixture')",
      [userId, schoolId, email],
    );
    await db.query("SELECT set_config('app.school_id', '', true)");
    expect((await db.query("SELECT id FROM users WHERE id = $1", [userId])).rowCount).toBe(0);
    const found = await db.query("SELECT id FROM public.auth_find_user($1)", [
      ` ${email.toUpperCase()} `,
    ]);
    expect(found.rows).toEqual([{ id: userId }]);
  } finally {
    await db.query("ROLLBACK");
  }
});

it("covers every application table and forces RLS under its migration owner", async () => {
  const { rows } = await db.query<{
    name: string;
    enabled: boolean;
    forced: boolean;
    owner: string;
    required: boolean;
  }>(`
    SELECT c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
           pg_get_userbyid(c.relowner) AS owner, a.attnotnull AS required
    FROM pg_class c
    LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname =
      CASE WHEN c.relname = 'schools' THEN 'id' ELSE 'school_id' END
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
      AND c.relname <> '_prisma_migrations'
  `);
  expect(rows.map((row) => row.name).sort()).toEqual([...tenantTables].sort());
  for (const row of rows) {
    expect(row, row.name).toMatchObject({
      enabled: true,
      forced: true,
      owner: "app_owner",
      required: !["users", "auth_sessions"].includes(row.name),
    });
  }
});

it("grants runtime access only through the scoped tenant and platform policies", async () => {
  const { rows } = await db.query<{
    tablename: string;
    policyname: string;
    roles: string[];
    cmd: string;
    qual: string;
    with_check: string;
  }>(`
    SELECT tablename, policyname, roles::text[], cmd, qual, with_check
    FROM pg_policies WHERE schemaname = 'public'
  `);
  for (const table of tenantTables) {
    const policies = rows.filter((p) => p.tablename === table);
    const expected = ["tenant_isolation", "platform_access"];
    if (table === "users") expected.push("auth_lookup_user");
    if (table === "whatsapp_accounts") expected.push("whatsapp_lookup_account");
    if (table === "device_tokens") expected.push("device_handover_read", "device_handover_delete");
    expect(policies.map((p) => p.policyname).sort(), table).toEqual(expected.sort());
    const tenant = policies.find((p) => p.policyname === "tenant_isolation");
    expect(tenant, table).toMatchObject({ roles: ["app_user"], cmd: "ALL" });
    const key = table === "schools" ? "id" : "school_id";
    const scope = `${key}=nullifcurrent_setting'app.school_id',true,''::uuid`;
    for (const expression of [tenant?.qual, tenant?.with_check]) {
      expect(expression?.toLowerCase().replace(/::text|[()\s]/g, ""), table).toBe(scope);
    }
    expect(
      policies.find((p) => p.policyname === "platform_access"),
      table,
    ).toMatchObject({ roles: ["app_admin"], cmd: "ALL", qual: "true", with_check: "true" });
  }
  expect(rows.find((p) => p.policyname === "auth_lookup_user")).toMatchObject({
    tablename: "users",
    roles: ["app_owner"],
    cmd: "SELECT",
    qual: expect.stringContaining("app.auth_lookup_login"),
  });
  expect(rows.find((p) => p.policyname === "whatsapp_lookup_account")).toMatchObject({
    tablename: "whatsapp_accounts",
    roles: ["app_owner"],
    cmd: "SELECT",
    qual: expect.stringContaining("app.whatsapp_lookup_phone"),
  });
  for (const [policyname, cmd] of [
    ["device_handover_read", "SELECT"],
    ["device_handover_delete", "DELETE"],
  ])
    expect(rows.find((p) => p.policyname === policyname)).toMatchObject({
      tablename: "device_tokens",
      roles: ["app_owner"],
      cmd,
      qual: expect.stringContaining("app.device_handover_token"),
    });
});

it("keeps runtime roles unprivileged and restricts every special function to the application", async () => {
  const roles = await db.query(`
    SELECT rolname AS name, rolsuper AS superuser, rolbypassrls AS bypass
    FROM pg_roles WHERE rolname IN ('app_user','app_admin','app_owner') ORDER BY rolname
  `);
  expect(roles.rows).toEqual(
    ["app_admin", "app_owner", "app_user"].map((name) => ({
      name,
      superuser: false,
      bypass: false,
    })),
  );
  const privileges = await db.query(`
    SELECT pg_has_role('app_user', 'app_admin', 'MEMBER') AS admin_member,
           pg_has_role('app_user', 'app_owner', 'MEMBER') AS owner_member,
           has_table_privilege('app_user', 'public._prisma_migrations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS user_history,
           has_table_privilege('app_admin', 'public._prisma_migrations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS admin_history
  `);
  expect(privileges.rows[0]).toEqual({
    admin_member: false,
    owner_member: false,
    user_history: false,
    admin_history: false,
  });
  for (const signature of [
    "public.auth_find_user(text)",
    "public.whatsapp_find_school(text)",
    "public.device_token_release(text)",
  ]) {
    const lookup = await db.query(
      `
    SELECT p.prosecdef AS definer, pg_get_userbyid(p.proowner) AS owner, p.proconfig AS settings,
           has_function_privilege('app_user', p.oid, 'EXECUTE') AS runtime,
           has_function_privilege('app_admin', p.oid, 'EXECUTE') AS platform,
           EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f',p.proowner)))
                   WHERE grantee = 0 AND privilege_type = 'EXECUTE') AS public
    FROM pg_proc p WHERE p.oid = to_regprocedure($1)
  `,
      [signature],
    );
    expect(lookup.rows[0], signature).toEqual({
      definer: true,
      owner: "app_owner",
      runtime: true,
      platform: false,
      public: false,
      settings: ["search_path=pg_catalog, pg_temp"],
    });
  }
  await db.query("BEGIN");
  try {
    await db.query("SELECT set_config('app.auth_lookup_login', 'prior@example.test', true)");
    await db.query("SELECT id FROM public.auth_find_user($1)", ["owner1@example.test"]);
    await db.query("SELECT set_config('app.whatsapp_lookup_phone', 'prior-phone', true)");
    await db.query("SELECT public.whatsapp_find_school($1)", ["phone-unknown"]);
    await db.query("SELECT set_config('app.device_handover_token', 'prior-token', true)");
    await db.query("SELECT public.device_token_release($1)", ["token-unknown"]);
    const restored = await db.query(`SELECT current_setting('app.auth_lookup_login') AS login,
      current_setting('app.whatsapp_lookup_phone') AS phone,
      current_setting('app.device_handover_token') AS token`);
    expect(restored.rows[0]).toEqual({
      login: "prior@example.test",
      phone: "prior-phone",
      token: "prior-token",
    });
  } finally {
    await db.query("ROLLBACK");
  }
});

it("keeps linked tenant records in the same school", async () => {
  const { rows } = await db.query<{ child: string; parent: string; definition: string }>(`
    SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent,
           pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'f' AND convalidated
  `);
  for (const table of tenantTables.filter((table) => table !== "schools")) {
    expect(rows, table).toContainEqual({
      child: table,
      parent: "schools",
      definition: expect.stringContaining("FOREIGN KEY (school_id) REFERENCES schools(id)"),
    });
  }
  const tenantLinks = rows.filter((row) => row.parent !== "schools");
  const expectedLinks = [
    "enrollment_lessons:school_id, active_tick_id:audit_log",
    "enrollment_slot_changes:school_id, changed_by:users",
    "enrollment_slot_changes:school_id, enrollment_id:enrollments",
    "push_events:school_id, recipient_id:users",
    "push_events:school_id, source_id:audit_log",
    "auth_sessions:user_id:users",
    "auth_sessions:school_id, user_id:users",
    "device_tokens:school_id, user_id:users",
    "device_tokens:school_id, user_id, session_id:auth_sessions",
    "course_lessons:school_id, course_id:courses",
    "enrollments:school_id, student_id:students",
    "enrollments:school_id, course_id:courses",
    "enrollments:school_id, trainer_id:users",
    "enrollment_lessons:school_id, enrollment_id:enrollments",
    "enrollment_lessons:school_id, completed_by:users",
    "enrollment_lessons:school_id, enrollment_id, session_id:class_sessions",
    "class_sessions:school_id, enrollment_id:enrollments",
    "class_sessions:school_id, trainer_id:users",
    "class_sessions:school_id, changed_by:users",
    "payments:school_id, enrollment_id:enrollments",
    "payments:school_id, recorded_by:users",
    "receipt_files:school_id, payment_id:payments",
    "report_exports:school_id, requested_by:users",
    "messages:school_id, student_id:students",
    "messages:school_id, generation_id:whatsapp_attempts",
    "messages:school_id, retry_of_id:messages",
    "whatsapp_accounts:school_id, generation_id:whatsapp_attempts",
    "whatsapp_attempts:school_id, owner_id:users",
    "whatsapp_attempts:school_id, generation_id:whatsapp_attempts",
    "whatsapp_callbacks:school_id, account_id:whatsapp_accounts",
    "whatsapp_callbacks:school_id, generation_id:whatsapp_attempts",
  ];
  expect(
    tenantLinks
      .map(({ child, parent, definition }) => {
        const columns = /^FOREIGN KEY \(([^)]*)\) REFERENCES/.exec(definition)?.[1];
        if (columns?.includes("school_id"))
          expect(definition).toContain(`REFERENCES ${parent}(school_id,`);
        return `${child}:${columns}:${parent}`;
      })
      .sort(),
  ).toEqual(expectedLinks.sort());
});

it("retains the trainer exclusion and every partial unique index", async () => {
  expect((await db.query("SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'")).rowCount).toBe(
    1,
  );
  const exclusion = await db.query(`
    SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid = 'public.class_sessions'::regclass AND contype = 'x' AND convalidated AND conname = 'no_trainer_overlap'
  `);
  const definition = exclusion.rows[0]?.definition;
  expect(definition).toContain(
    "EXCLUDE USING gist (trainer_id WITH =, tstzrange(starts_at, ends_at) WITH &&)",
  );
  expect(definition).toContain("'scheduled'");
  expect(definition).toContain("'completed'");
  const indexes = await db.query(`
    SELECT indexrelid::regclass::text AS name, pg_get_indexdef(indexrelid) AS definition
    FROM pg_index WHERE indrelid IN
      ('public.class_sessions'::regclass, 'public.users'::regclass, 'public.students'::regclass)
      AND indisvalid AND indisready AND indisunique AND indpred IS NOT NULL
  `);
  expect(indexes.rows).toEqual(
    expect.arrayContaining([
      {
        name: "class_sessions_generated_date_key",
        definition: expect.stringContaining(
          "(enrollment_id, generated_for) WHERE (generated_for IS NOT NULL)",
        ),
      },
      {
        name: "users_one_owner_per_school",
        definition: expect.stringContaining("(school_id) WHERE (role = 'owner'"),
      },
      {
        name: "students_wa_identity_key",
        definition: expect.stringMatching(
          /\(school_id, wa_waba_id, wa_user_id\) WHERE .*wa_waba_id IS NOT NULL.*archived_at IS NULL/,
        ),
      },
    ]),
  );
  const open = await db.query(
    "SELECT pg_get_indexdef('public.push_events_open_tickets_idx'::regclass) AS definition",
  );
  expect(open.rows[0]?.definition).toContain(
    "(school_id, recorded_at) WHERE (tickets IS NOT NULL)",
  );
});

it("retains the validated business checks and active history and scope triggers", async () => {
  const checks = await db.query<{ name: string }>(`
    SELECT conname AS name FROM pg_constraint WHERE connamespace = 'public'::regnamespace
      AND contype = 'c' AND convalidated
  `);
  expect(checks.rows.map((row) => row.name)).toEqual(
    expect.arrayContaining([
      "schools_working_days_check",
      "users_role_school_check",
      "users_login_identity_check",
      "users_totp_last_step_check",
      "courses_fee_check",
      "courses_class_minutes_check",
      "course_lessons_seq_check",
      "enrollments_fee_check",
      "enrollments_lessons_total_check",
      "enrollments_slot_minutes_check",
      "enrollment_lessons_seq_check",
      "class_sessions_time_check",
      "payments_amount_check",
      "payments_void_details_check",
      "receipt_counters_last_no_check",
      "receipt_files_ready_check",
      "receipt_files_claim_check",
      "report_exports_request_check",
      "report_exports_claim_check",
      "report_exports_file_check",
      "push_events_kind_check",
      "push_events_reason_check",
      "push_events_tickets_check",
      "messages_outbound_key_check",
      "messages_claim_check",
      "messages_uncertain_check",
      "messages_student_delivery_check",
      "messages_owner_test_check",
      "students_wa_identity_check",
      "whatsapp_accounts_billing_check",
      "whatsapp_accounts_driver_check",
      "whatsapp_accounts_assignment_check",
      "whatsapp_accounts_connected_check",
      "whatsapp_attempts_stage_check",
      "whatsapp_attempts_claim_check",
      "whatsapp_attempts_outcome_check",
      "whatsapp_attempts_secret_check",
      "whatsapp_callbacks_kind_check",
      "whatsapp_callbacks_state_check",
    ]),
  );
  const triggers = await db.query<{ name: string; function: string }>(`
    SELECT t.tgname AS name, p.proname AS function FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid WHERE p.pronamespace = 'public'::regnamespace
      AND NOT t.tgisinternal AND t.tgenabled IN ('O','A')
  `);
  expect(triggers.rows).toEqual(
    expect.arrayContaining([
      { name: "auth_sessions_platform_user_check", function: "check_platform_auth_session" },
      { name: "users_keep_scope", function: "keep_user_scope" },
      { name: "payments_keep_history", function: "keep_payment_history" },
      { name: "audit_log_check_actor", function: "check_audit_actor" },
      { name: "receipt_files_preserve_inputs", function: "keep_receipt_inputs" },
      { name: "receipt_files_keep_ready", function: "keep_ready_receipt_file" },
    ]),
  );
});

it("restricts the validated push kind check to known events", async () => {
  const { rows } = await db.query<{
    definition: string;
  }>(`SELECT pg_get_constraintdef(oid) AS definition
 FROM pg_constraint WHERE conrelid='push_events'::regclass AND conname='push_events_kind_check' AND convalidated`);
  expect(rows[0]?.definition.match(/'[^']+'/g)).toEqual([
    "'new_student'",
    "'schedule_changed'",
    "'schedule_failed'",
    "'receipt_failed'",
    "'report_failed'",
    "'message_failed'",
    "'whatsapp_action_needed'",
  ]);
});
