import { constants } from "node:fs";
import { link, lstat, mkdir, mkdtemp, open, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join, parse, resolve, sep } from "node:path";
import { z } from "zod";
import {
  checkedReceipt,
  checkLogoKey,
  type LogoStore,
  maxLogoBytes,
  maxReceiptBytes,
  ReceiptNotFound,
  type ReceiptStore,
  receiptFilename,
} from "./types.js";

function hasCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}

// Walk each directory without following links under a trusted, private local root.
// macOS makes /tmp and /var aliases of /private/tmp and /private/var.
async function directories(path: string, create = false) {
  const absolute = resolve(path);
  const full =
    process.platform === "darwin" ? absolute.replace(/^\/(tmp|var)\//, "/private/$1/") : absolute;
  let current = parse(full).root;
  for (const part of full.slice(current.length).split(sep)) {
    current = join(current, part);
    const info = await lstat(current).catch(async (missing) => {
      if (!create || !hasCode(missing, "ENOENT")) throw missing;
      try {
        await mkdir(current, { mode: 0o700 });
      } catch (error) {
        if (!hasCode(error, "EEXIST")) throw error;
      }
      return lstat(current);
    });
    if (!info.isDirectory()) throw new Error("Unsafe storage directory");
  }
}

async function readPrivate(path: string, max: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > max)
      throw new Error("Unsafe storage file");
    return await file.readFile();
  } finally {
    await file.close();
  }
}

const privateFile = { flag: "wx", mode: 0o600 } as const;
export function createLocalLogoStore(directory: string, schoolId: string): LogoStore {
  z.uuid().parse(schoolId);
  function file(key: string) {
    checkLogoKey(schoolId, key);
    return join(directory, key);
  }
  return {
    async put(key, bytes) {
      const target = file(key);
      if (bytes.length > maxLogoBytes) throw new Error("Logo too large");
      await directories(dirname(target), true);
      const stage = await mkdtemp(join(dirname(target), ".logo-"));
      try {
        const temp = join(stage, "image");
        await writeFile(temp, bytes, privateFile);
        await link(temp, target);
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
    },
    async get(key) {
      const target = file(key);
      await directories(dirname(target));
      return readPrivate(target, maxLogoBytes);
    },
    async remove(key) {
      const target = file(key);
      try {
        await directories(dirname(target));
        if (!(await lstat(target)).isFile()) throw new Error("Unsafe logo file");
        await unlink(target);
      } catch (error) {
        if (!hasCode(error, "ENOENT")) throw error;
      }
    },
  };
}

export function createLocalReceiptStore(directory: string, schoolId: string): ReceiptStore {
  z.uuid().parse(schoolId);
  function file(key: string) {
    receiptFilename(key, schoolId);
    return join(directory, key);
  }
  return {
    async putIfAbsent(key, bytes, input) {
      const target = file(key);
      const { metadata } = checkedReceipt(bytes, input);
      await directories(dirname(target), true);
      // A valid published entry is a nonempty directory. POSIX rename cannot
      // replace it, so racing publishers never expose a partial pair of files.
      const stage = await mkdtemp(join(dirname(target), ".receipt-"));
      try {
        await writeFile(join(stage, "receipt.pdf"), bytes, privateFile);
        await writeFile(join(stage, "metadata.json"), JSON.stringify(metadata), privateFile);
        try {
          // Also reject empty directories and links left by an external actor.
          const found = await lstat(target);
          if (!found.isDirectory()) throw new Error("Unsafe receipt location");
          return "exists";
        } catch (error) {
          if (!hasCode(error, "ENOENT")) throw error;
        }
        try {
          await rename(stage, target);
          return "stored";
        } catch (error) {
          if (hasCode(error, "ENOTEMPTY") || hasCode(error, "EEXIST")) return "exists";
          throw error;
        }
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
    },
    async read(key) {
      const target = file(key);
      try {
        await directories(target);
      } catch (error) {
        if (hasCode(error, "ENOENT")) throw new ReceiptNotFound();
        throw error;
      }
      // Missing or invalid files within a published entry indicate corruption.
      const bytes = await readPrivate(join(target, "receipt.pdf"), maxReceiptBytes);
      const metadata = await readPrivate(join(target, "metadata.json"), 1024);
      return checkedReceipt(bytes, JSON.parse(metadata.toString("utf8")));
    },
  };
}
