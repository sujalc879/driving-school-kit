import { Pool } from "pg";

export function createDatabaseHealthProbe(databaseUrl: string) {
  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 1_000,
    query_timeout: 1_500,
    statement_timeout: 1_500,
    max: 2,
  });

  // pg removes the idle client before emitting this event. A later probe can reconnect.
  pool.on("error", () => process.emitWarning("PostgreSQL health probe lost an idle connection"));

  return {
    async check(): Promise<void> {
      await pool.query("SELECT 1");
    },
    close(): Promise<void> {
      return pool.end();
    },
  };
}
