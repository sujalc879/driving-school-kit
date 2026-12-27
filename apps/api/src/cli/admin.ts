// Create a company admin on a server, or reset one who lost their password or phone:
//   admin <email address> [name]
import { randomBytes } from "node:crypto";
import { disconnectDatabase, withPlatform } from "@ds/db";
import { monitor } from "@ds/integrations/monitoring";
import { emailSchema } from "@ds/shared/contract";
import { hash } from "@node-rs/argon2";
import { resetAdmin } from "../modules/admin/accounts/service.js";
import { AppError } from "../plugins/errors.js";

const [address, name = "Admin"] = process.argv.slice(2);
const email = emailSchema.safeParse(address);
if (!email.success) {
  console.log("Usage: admin <email address> [name]");
  process.exit(2);
}
const password = randomBytes(15).toString("base64url");
const log = monitor("api");
try {
  const passwordHash = await hash(password);
  // There is no signed-in admin yet, so this is the one use outside the admin routes. It
  // needs access to the server itself.
  const outcome = await withPlatform((tx) =>
    resetAdmin(tx, { email: email.data, name, passwordHash }),
  );
  log.warn(outcome === "created" ? "admin_created" : "admin_reset");
  console.log(`
The admin account was ${outcome}. Sign in at ${process.env.APP_URL ?? "the web app"} with

  ${email.data}
  ${password}

This password works once. You then pair an authenticator app and choose your own password.`);
} catch (error) {
  log.error("admin_failed", {}, error);
  console.log(error instanceof AppError ? error.message : "It failed. The line above says where.");
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
