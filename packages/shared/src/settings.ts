import type { z } from "zod";

export type Env = Record<string, string | undefined>;

/** A setting is missing or wrong. A log may show its name as the code, never its value. */
export class SettingError extends Error {
  constructor(readonly code: string) {
    super(`Check the setting ${code}`);
  }
}

/** Read one setting. A blank one counts as missing. */
export function setting<T>(name: string, schema: z.ZodType<T>, env: Env = process.env): T {
  const result = schema.safeParse(env[name]?.trim() || undefined);
  if (!result.success) throw new SettingError(name);
  return result.data;
}
