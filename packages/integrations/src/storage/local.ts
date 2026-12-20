import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export type LogoStore = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
};
export function createLocalLogoStore(directory: string): LogoStore {
  function file(key: string) {
    if (!/^schools\/[a-f0-9-]{36}\/logos\/[a-f0-9-]{36}\.(png|jpg)$/.test(key))
      throw new Error("Invalid logo key");
    return join(directory, key);
  }
  return {
    async put(key, bytes) {
      const target = file(key);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, bytes, { flag: "wx", mode: 0o600 });
    },
    async get(key) {
      return readFile(file(key));
    },
    async remove(key) {
      await rm(file(key), { force: true });
    },
  };
}
