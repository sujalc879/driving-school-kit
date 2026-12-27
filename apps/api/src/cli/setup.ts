// Prepare the database server, or set new passwords: setup
// It reads the same three addresses that the programs use, so that they always fit together.
// The first user comes in the form in which AWS stores it: {"username":"…","password":"…"}
import { roleNames, setupDatabase } from "@ds/db/setup";
import { monitor } from "@ds/integrations/monitoring";
import { SettingError, setting } from "@ds/shared/settings";
import { z } from "zod";

const log = monitor("api");
const address = z.url({ protocol: /^postgres(?:ql)?$/ });
const masterSchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue("Not JSON");
      return z.NEVER;
    }
  })
  .pipe(z.object({ username: z.string().min(1), password: z.string().min(1) }));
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
  const master = new URL(setting(settings.app_owner, address));
  master.pathname = "/postgres";
  const { username, password } = setting("DATABASE_MASTER_SECRET", masterSchema);
  master.username = encodeURIComponent(username);
  master.password = encodeURIComponent(password);
  await setupDatabase({ masterUrl: master.href, database, passwords });
  log.info("database_ready");
} catch (error) {
  log.error("setup_failed", {}, error);
  process.exitCode = 1;
}
