import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });

const [command, ...input] = process.argv.slice(2);
const args = input[0] === "--" ? input.slice(1) : input;

function run(program: string, commandArgs: string[]) {
  const result = spawnSync(program, commandArgs, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function requireLocalDevDatabase(variable: string) {
  const value = process.env[variable];
  const url = value ? new URL(value) : undefined;
  if (
    process.env.NODE_ENV === "production" ||
    !url ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/driving_school"
  ) {
    throw new Error(`${variable} must point to the local driving_school development database`);
  }
}

function seed() {
  requireLocalDevDatabase("DATABASE_URL");
  requireLocalDevDatabase("DATABASE_ADMIN_URL");
  process.env.NODE_ENV = "development";
  run("tsx", ["seed/index.ts"]);
}

switch (command) {
  case "new":
    if (args.length !== 2 || args[0] !== "--name" || !/^[a-z0-9_]+$/.test(args[1] ?? "")) {
      throw new Error("Use pnpm db:migration:new -- --name <migration_name>");
    }
    requireLocalDevDatabase("DATABASE_MIGRATE_URL");
    run("prisma", ["migrate", "dev", "--create-only", ...args]);
    break;
  case "deploy":
    if (args.length === 1 && args[0] === "--test") {
      if (!process.env.TEST_DATABASE_MIGRATE_URL) {
        throw new Error("TEST_DATABASE_MIGRATE_URL is required");
      }
      process.env.DATABASE_MIGRATE_URL = process.env.TEST_DATABASE_MIGRATE_URL;
    } else if (args.length !== 0) {
      throw new Error("Use pnpm db:migrate or pnpm db:migrate -- --test");
    }
    run("prisma", ["migrate", "deploy"]);
    break;
  case "seed":
    if (args.length !== 0) throw new Error("Use pnpm db:seed");
    seed();
    break;
  case "reset":
    if (args.length !== 0) throw new Error("Use pnpm db:reset");
    requireLocalDevDatabase("DATABASE_MIGRATE_URL");
    requireLocalDevDatabase("DATABASE_URL");
    requireLocalDevDatabase("DATABASE_ADMIN_URL");
    run("prisma", ["migrate", "reset", "--force"]);
    seed();
    break;
  default:
    throw new Error("Unknown database command");
}
