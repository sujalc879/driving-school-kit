import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { Client } from "pg";

export const roleNames = ["app_owner", "app_user", "app_admin"] as const;
type Role = (typeof roleNames)[number];
export type Setup = {
  /** The user that came with the server. On RDS it is not a superuser. */
  masterUrl: string;
  database: string;
  passwords: Record<Role, string>;
  /** Tests use names of their own, because a role belongs to the whole server. */
  prefix?: string;
};

/**
 * The form in which PostgreSQL stores a password. Sending it instead of the password keeps
 * the password out of the server's log if a statement ever fails.
 */
export function scramVerifier(password: string, salt = randomBytes(16)) {
  const iterations = 4096;
  const salted = pbkdf2Sync(password.normalize("NFKC"), salt, iterations, 32, "sha256");
  const hmac = (text: string) => createHmac("sha256", salted).update(text).digest();
  const stored = createHash("sha256").update(hmac("Client Key")).digest("base64");
  const server = hmac("Server Key").toString("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${stored}:${server}`;
}

async function connected(url: string, work: (client: Client) => Promise<void>) {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

/**
 * Create the database and its three roles, or bring an existing one up to date. It can run
 * again at any time and then only sets the passwords. The local twin of this function is
 * docker/postgres/init/01-roles.sql.
 */
export async function setupDatabase({ masterUrl, database, passwords, prefix = "" }: Setup) {
  const plain = /^[a-z][a-z0-9_]{0,40}$/;
  const names = roleNames.map((role) => `${prefix}${role}`);
  for (const name of [database, ...names]) if (!plain.test(name)) throw Error("Unexpected name");
  const [owner, user, admin] = names;
  const both = `${user}, ${admin}`;

  await connected(masterUrl, async (client) => {
    const exists = async (query: string, name: string) =>
      !!(await client.query(query, [name])).rowCount;
    for (const [i, role] of roleNames.entries()) {
      const name = names[i] ?? "";
      if (!(await exists("SELECT 1 FROM pg_roles WHERE rolname = $1", name)))
        await client.query(`CREATE ROLE ${name}`);
      await client.query(`ALTER ROLE ${name} LOGIN PASSWORD '${scramVerifier(passwords[role])}'`);
    }
    // Only a member can create something for a role. A superuser would not need this.
    await client.query(`GRANT ${owner} TO CURRENT_USER WITH INHERIT TRUE, SET TRUE`);
    if (!(await exists("SELECT 1 FROM pg_database WHERE datname = $1", database)))
      await client.query(`CREATE DATABASE ${database} OWNER ${owner}`);
    await client.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${both}`);
  });

  const inside = new URL(masterUrl);
  inside.pathname = `/${database}`;
  await connected(inside.href, async (client) => {
    await client.query(`GRANT USAGE ON SCHEMA public TO ${both}`);
    for (const rights of [
      "SELECT, INSERT, UPDATE, DELETE ON TABLES",
      "USAGE, SELECT ON SEQUENCES",
      "EXECUTE ON FUNCTIONS",
    ])
      await client.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA public GRANT ${rights} TO ${both}`,
      );
    const { rows } = await client.query(
      "SELECT rolname FROM pg_roles WHERE rolname = ANY($1) AND (rolsuper OR rolbypassrls OR rolcreaterole)",
      [names],
    );
    // Row security would not apply to such a role.
    if (rows.length) throw Error("A role has too many rights");
    await client.query(`REVOKE ${owner} FROM CURRENT_USER`);
  });
}
