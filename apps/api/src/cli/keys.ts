// Prove that today's DATA_ENCRYPTION_KEY opens everything that was stored with it: keys
import { disconnectDatabase, withPlatform } from "@ds/db";
import { monitor } from "@ds/integrations/monitoring";
import { lockedOut } from "../modules/admin/accounts/service.js";
import { authCrypto } from "../modules/auth/crypto.js";

const log = monitor("api");
try {
  const crypto = authCrypto();
  const { admins, schools } = await withPlatform((tx) => lockedOut(tx, crypto));
  if (admins || schools) {
    console.log(`FAILED  keys: ${admins} admins and ${schools} schools need the old key`);
    process.exitCode = 1;
  } else console.log("ok      keys");
} catch (error) {
  log.error("keys_failed", {}, error);
  console.log("FAILED  keys");
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
