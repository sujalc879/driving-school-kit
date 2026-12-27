import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

/**
 * Prisma's engine has its own words for a checked, encrypted connection. The address stays in
 * the form that the programs use: ?sslmode=verify-full&sslrootcert=/etc/ssl/rds-ca.pem
 */
function forEngine(address?: string) {
  if (!address) return address;
  const url = new URL(address);
  const authority = url.searchParams.get("sslrootcert");
  if (!authority) return address;
  url.searchParams.delete("sslrootcert");
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslaccept", "strict");
  url.searchParams.set("sslcert", authority);
  return url.href;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: forEngine(process.env.DATABASE_MIGRATE_URL),
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
