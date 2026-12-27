import { createHash, randomUUID } from "node:crypto";
import { type Tx, withPlatform, withSchool } from "@ds/db";
import { exportKey, exportStore } from "@ds/integrations/storage";
import { formatDate, formatTime, istDate } from "@ds/shared";
import { setting } from "@ds/shared/settings";
import { now } from "@ds/shared/time";
import { Redis } from "ioredis";
import { z } from "zod";
import { printHtml } from "./documents.js";

/** Something is set up wrong. Its text is ours and safe to show. */
export class Finding extends Error {}
function expected(condition: unknown, text: string): asserts condition {
  if (!condition) throw new Finding(text);
}

/** Ask the database about the role and the connection that we really use. */
const facts = (tx: Tx) =>
  tx.$queryRaw<{ powerful: boolean; encrypted: boolean }[]>`
    SELECT rolsuper OR rolbypassrls AS powerful,
           (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS encrypted
    FROM pg_roles WHERE rolname = current_user`;

async function database() {
  // A made-up school. Row security must show nothing, whatever the tables hold.
  await withSchool(randomUUID(), async (tx) => {
    expected((await tx.school.count()) === 0, "Row security does not hide other schools");
    expected(!(await facts(tx))[0]?.powerful, "The role of the programs has too many rights");
  });
  await withPlatform(async (tx) => {
    await tx.school.count();
    expected(!(await facts(tx))[0]?.powerful, "The role of the admins has too many rights");
  });
}

async function encryption() {
  const rows = [...(await withSchool(randomUUID(), facts)), ...(await withPlatform(facts))];
  expected(
    rows.length === 2 && rows.every((row) => row.encrypted),
    "The connection to the database is not encrypted",
  );
}

async function redis() {
  const client = new Redis(setting("REDIS_URL", z.string()), {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  client.on("error", () => {
    /* The command below reports it. */
  });
  try {
    await client.connect();
    const [, policy] = z
      .tuple([z.string(), z.string()])
      .parse(await client.config("GET", "maxmemory-policy"));
    // With any other policy, a full Redis drops waiting jobs.
    expected(policy === "noeviction", "Redis may drop waiting jobs");
  } finally {
    client.disconnect();
  }
}

/** Store, read and delete one small file under a made-up school. */
async function storage() {
  const [schoolId, exportId] = [randomUUID(), randomUUID()];
  const key = exportKey(schoolId, exportId, "pdf");
  const bytes = Buffer.from("%PDF-check");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const at = now().toISOString();
  const store = exportStore(schoolId);
  // S3 answers "forbidden" for a missing file if one permission is missing. Receipts would
  // then never be made, because the worker first looks for an earlier copy.
  const answer = await store.read(key).catch((error) => error?.constructor?.name);
  expected(answer === "ExportNotFound", "A missing file is not reported as missing");
  const about = { exportId, view: "monthly", period: "2026-04", format: "pdf" } as const;
  await store.putIfAbsent(key, bytes, { ...about, sha256, asOf: at, publishedAt: at });
  const { versionId } = await store.read(key);
  await store.remove(key, versionId);
  const after = await store.read(key).catch((error) => error?.constructor?.name);
  expected(after === "ExportNotFound", "A deleted file is still there");
}

async function documents() {
  const pdf = await printHtml("<p>₹1,23,456 · बंद</p>");
  expected(Buffer.from(pdf.subarray(0, 5)).toString() === "%PDF-", "The browser printed no PDF");
}

/** How much a database holds. Compare a restored backup with the real one. */
export async function count() {
  const { last, ...numbers } = await withPlatform(async (tx) => ({
    schools: await tx.school.count(),
    students: await tx.student.count(),
    payments: await tx.payment.count(),
    last: (await tx.payment.aggregate({ _max: { createdAt: true } }))._max.createdAt,
  }));
  const at = last && `${formatDate(istDate(last))}, ${formatTime(last.toISOString())}`;
  return { ...numbers, "last payment": at ?? "none" };
}

/** Everything that the worker needs from this server. Nothing stays behind. */
export const checks = { database, encryption, redis, storage, documents };
