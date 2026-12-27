import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { roleNames, scramVerifier, setupDatabase } from "../src/setup.js";

const rootUrl = process.env.TEST_DATABASE_ROOT_URL ?? "";
const id = `t${randomBytes(4).toString("hex")}_`;
const database = `${id}school`;
const master = `${id}master`;
const names = roleNames.map((role) => `${id}${role}`);

function url(user: string, password: string, path = database) {
  const one = new URL(rootUrl);
  Object.assign(one, { username: user, password, pathname: `/${path}` });
  return one.href;
}
async function query(connectionString: string, text: string) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    return (await client.query(text)).rows;
  } finally {
    await client.end();
  }
}
const passwords = (word: string) => ({
  app_owner: `${word}-owner`,
  app_user: `${word}-user ' $ \\ ₹`,
  app_admin: `${word}-admin`,
});

beforeAll(async () => {
  // Like the first user of an RDS server: it may create roles and databases, and nothing more.
  await query(rootUrl, `CREATE ROLE ${master} LOGIN CREATEDB CREATEROLE PASSWORD 'master'`);
});
afterAll(async () => {
  await query(rootUrl, `DROP DATABASE IF EXISTS ${database}`);
  for (const name of [...names, master]) await query(rootUrl, `DROP ROLE IF EXISTS ${name}`);
});

it("sets up a database without superuser rights", async () => {
  const masterUrl = url(master, "master", "postgres");
  const [first, second] = [passwords("first"), passwords("second")];
  await setupDatabase({ masterUrl, database, passwords: first, prefix: id });

  // The owner creates tables as a migration does. The other two may use them.
  const [owner, user, admin] = names as [string, string, string];
  const asOwner = url(owner, first.app_owner);
  await query(asOwner, "CREATE EXTENSION btree_gist");
  await query(
    asOwner,
    `CREATE TABLE notes (school_id uuid NOT NULL, note text);
     ALTER TABLE notes ENABLE ROW LEVEL SECURITY; ALTER TABLE notes FORCE ROW LEVEL SECURITY;
     CREATE POLICY one_school ON notes TO ${user}
       USING (school_id = nullif(current_setting('app.school_id', true), '')::uuid);
     CREATE POLICY all_schools ON notes TO ${admin} USING (true) WITH CHECK (true);`,
  );
  await query(
    url(admin, first.app_admin),
    "INSERT INTO notes VALUES (gen_random_uuid(), 'one'), (gen_random_uuid(), 'two')",
  );
  const count = "SELECT count(*)::int AS rows FROM notes";
  expect(await query(url(admin, first.app_admin), count)).toEqual([{ rows: 2 }]);
  // Without a school, row security shows nothing, not even to the owner.
  expect(await query(url(user, first.app_user), count)).toEqual([{ rows: 0 }]);
  expect(await query(asOwner, count)).toEqual([{ rows: 0 }]);
  await expect(query(url(user, first.app_user), "CREATE TABLE more (id int)")).rejects.toThrow();

  // A second run keeps the data and changes only the passwords.
  await setupDatabase({ masterUrl, database, passwords: second, prefix: id });
  expect(await query(url(admin, second.app_admin), count)).toEqual([{ rows: 2 }]);
  expect(await query(url(user, second.app_user), count)).toEqual([{ rows: 0 }]);
  for (const [name, password] of [
    [owner, first.app_owner],
    [user, first.app_user],
    [admin, first.app_admin],
  ] as const)
    await expect(query(url(name, password), "SELECT 1"), name).rejects.toThrow(
      /password authentication failed/,
    );

  const rights = await query(
    rootUrl,
    `SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb AS powerful FROM pg_roles
     WHERE rolname LIKE '${id}app%'`,
  );
  expect(rights).toEqual(Array(3).fill({ powerful: false }));
  // The master user gave its own way in back, and strangers have none.
  expect(
    await query(
      rootUrl,
      `SELECT m.set_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
       JOIN pg_roles u ON u.oid = m.member
       WHERE r.rolname = '${owner}' AND u.rolname = '${master}' AND m.set_option`,
    ),
  ).toEqual([]);
  const [access] = await query(
    rootUrl,
    `SELECT datacl::text AS acl FROM pg_database WHERE datname = '${database}'`,
  );
  expect(access.acl).not.toMatch(/[{,]=/);
});

it("stores a password in PostgreSQL's own form", async () => {
  // An example made by PostgreSQL 17 for the password "pencil" and this salt.
  const salt = Buffer.from("W22ZaJ0SNY7soEsUEjb6gQ==", "base64");
  expect(scramVerifier("pencil", salt)).toBe(
    "SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU=",
  );
  await expect(
    setupDatabase({ masterUrl: rootUrl, database: "a; DROP", passwords: passwords("x") }),
  ).rejects.toThrow("Unexpected name");
});
