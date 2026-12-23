import { constants } from "node:fs";
import { link, lstat, mkdir, mkdtemp, open, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join, parse, resolve, sep } from "node:path";
import { z } from "zod";
import {
  checkedExport,
  checkedReceipt,
  checkLogoKey,
  ExportNotFound,
  type ExportStore,
  exportFilename,
  type LogoStore,
  maxExportBytes,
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

async function publish(
  target: string,
  name: "receipt.pdf" | "report",
  bytes: Uint8Array,
  metadata: unknown,
): Promise<"stored" | "exists"> {
  await directories(dirname(target), true);
  // A valid published entry is a nonempty directory. POSIX rename cannot
  // replace it, so racing publishers never expose a partial pair of files.
  const stage = await mkdtemp(join(dirname(target), ".private-"));
  try {
    await writeFile(join(stage, name), bytes, privateFile);
    await writeFile(join(stage, "metadata.json"), JSON.stringify(metadata), privateFile);
    try {
      // Also reject empty directories and links left by an external actor.
      const found = await lstat(target);
      if (!found.isDirectory()) throw new Error("Unsafe private location");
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
      return publish(target, "receipt.pdf", bytes, metadata);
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

export function createLocalExportStore(directory: string, schoolId: string): ExportStore {
  z.uuid().parse(schoolId);
  function file(key: string) {
    exportFilename(key, schoolId);
    return join(directory, key);
  }
  // An interrupted deletion can leave an unpublished directory with only one file.
  async function resumeRemoval(key: string) {
    const deleting = `${file(key)}.deleting`;
    try {
      await directories(deleting);
      await rm(deleting, { recursive: true, force: true });
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error;
    }
  }
  return {
    resumeRemoval,
    async putIfAbsent(key, bytes, input) {
      const target = file(key);
      const { metadata } = checkedExport(key, schoolId, bytes, input);
      return publish(target, "report", bytes, metadata);
    },
    async read(key) {
      const target = file(key);
      try {
        await directories(target);
      } catch (error) {
        if (hasCode(error, "ENOENT")) throw new ExportNotFound();
        throw error;
      }
      const bytes = await readPrivate(join(target, "report"), maxExportBytes);
      const metadata = await readPrivate(join(target, "metadata.json"), 1024);
      return checkedExport(key, schoolId, bytes, JSON.parse(metadata.toString("utf8")));
    },
    async remove(key, versionId) {
      if (versionId !== undefined) throw new Error("Unexpected local version");
      const target = file(key);
      const deleting = `${target}.deleting`;
      await resumeRemoval(key);
      try {
        await directories(target);
      } catch (error) {
        if (hasCode(error, "ENOENT")) return;
        throw error;
      }
      for (const name of ["report", "metadata.json"]) {
        const entry = await lstat(join(target, name));
        if (!entry.isFile() || entry.nlink !== 1) throw new Error("Unsafe export file");
      }
      await rename(target, deleting);
      await resumeRemoval(key);
    },
  };
}
