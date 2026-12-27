// Prepare the database server once, or set new passwords: setup
// It reads the same three addresses that the programs use, so that they always fit together.
import { roleNames, setupDatabase } from "@ds/db/setup";
import { monitor } from "@ds/integrations/monitoring";
import { SettingError, setting } from "@ds/shared/settings";
import { z } from "zod";

const log = monitor("api");
const address = z.url({ protocol: /^postgres(?:ql)?$/ });
const settings = {
  app_owner: "DATABASE_MIGRATE_URL",
  app_user: "DATABASE_URL",
  app_admin: "DATABASE_ADMIN_URL",
} as const;

try {
  const databases = new Set<string>();
  const passwords = Object.fromEntries(
    roleNames.map((role) => {
      const url = new URL(setting(settings[role], address));
      if (url.username !== role || !url.password) throw new SettingError(settings[role]);
      databases.add(url.pathname.slice(1));
      return [role, decodeURIComponent(url.password)];
    }),
  ) as Record<(typeof roleNames)[number], string>;
  const [database, ...others] = databases;
  if (!database || others.length) throw new SettingError("DATABASE_URL");
  const masterUrl = setting("DATABASE_MASTER_URL", address);
  await setupDatabase({ masterUrl, database, passwords });
  log.info("database_ready");
} catch (error) {
  log.error("setup_failed", {}, error);
  process.exitCode = 1;
}
