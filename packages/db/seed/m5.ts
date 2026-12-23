import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { defaultLessons } from "@ds/shared";
import { receiptInputSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { hash } from "@node-rs/argon2";
import {
  disconnectDatabase,
  findUserForLogin,
  generateSessions,
  withSchool,
} from "../src/index.js";

const env = process.env,
  mode = process.argv[2],
  root = env.STORAGE_LOCAL_DIR ?? "";
const url = new URL(env.DATABASE_URL ?? "");
assert(
  env.NODE_ENV === "development" &&
    url.host === "127.0.0.1:54339" &&
    url.username === "app_user" &&
    url.pathname === "/driving_school" &&
    !url.search &&
    env.REDIS_URL === "redis://127.0.0.1:63809" &&
    env.WHATSAPP_DRIVER === "fake" &&
    env.PUSH_DRIVER === "fake" &&
    env.STORAGE_DRIVER === "local" &&
    isAbsolute(root) &&
    basename(root) === "storage",
  "Expected disposable M5 environment",
);

function schoolPng() {
  const uint = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  function chunk(name: string, data: Buffer) {
    const body = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([uint(data.length), body, uint(crc32(body))]);
  }
  const pixels = [];
  for (let y = 0; y < 96; y++) {
    pixels.push(0);
    for (let x = 0; x < 96; x++) {
      const road = Math.abs(x - 48) < 8 + y / 3;
      pixels.push(
        ...(!road
          ? [14, 130, 127]
          : Math.abs(x - 48) < 3 && y % 28 < 14
            ? [255, 197, 55]
            : [20, 44, 68]),
      );
    }
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.concat([uint(96), uint(96), Buffer.from([8, 2, 0, 0, 0])])),
    chunk("IDAT", deflateSync(Buffer.from(pixels))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const schoolId = "dc500000-0000-4000-8005-000000000001",
  email = "owner-m5@example.test";
async function create() {
  assert.equal(await findUserForLogin(email), null, "Fixture already exists");
  const password = randomUUID(),
    passwordHash = await hash(password),
    at = now();
  await writeFile(join(dirname(root), "school.png"), schoolPng(), { mode: 0o600, flag: "wx" });
  await withSchool(schoolId, async (tx) => {
    await tx.school.create({
      data: {
        id: schoolId,
        name: "Test Motor School",
        receiptPrefix: "TMS",
        address: "12 Test Road, Pune",
      },
    });
    const owner = await tx.user.create({
      data: {
        schoolId,
        email,
        name: "Test Owner",
        role: "owner",
        passwordHash,
        mustChangePassword: false,
      },
    });
    const trainer = await tx.user.create({
      data: {
        schoolId,
        name: "Suresh",
        role: "trainer",
        phoneE164: "+919999980002",
        passwordHash: await hash(randomUUID()),
        mustChangePassword: true,
      },
    });
    const course = await tx.course.create({
      data: { schoolId, name: "Manual car", feePaise: 650000 },
    });
    await tx.courseLesson.createMany({
      data: defaultLessons.map((title, i) => ({
        schoolId,
        courseId: course.id,
        title,
        seq: i + 1,
      })),
    });
    const student = await tx.student.create({
      data: {
        schoolId,
        name: "Ravi",
        phoneE164: "+919999980003",
        dob: new Date("2000-01-01"),
        whatsappOptIn: true,
        optInAt: at,
      },
    });
    const e = await tx.enrollment.create({
      data: {
        schoolId,
        studentId: student.id,
        trainerId: trainer.id,
        courseId: course.id,
        feePaise: 650000,
        discountPaise: 50000,
        lessonsTotal: defaultLessons.length,
        slotMinutes: 30,
        slotStart: new Date("1970-01-01T07:00Z"),
        startDate: new Date("2027-01-04"),
        clientRequestId: randomUUID(),
      },
    });
    await tx.enrollmentLesson.createMany({
      data: defaultLessons.map((title, i) => ({ schoolId, enrollmentId: e.id, title, seq: i + 1 })),
    });
    for (const [entity, entityId] of [
      ["student", student.id],
      ["enrollment", e.id],
    ] as const)
      await tx.auditLog.create({
        data: { schoolId, actorId: owner.id, entity, entityId, action: "create", at },
      });
    await generateSessions(tx, e.id, "regenerate", owner.id, at);
  });
  console.log(JSON.stringify({ email, password }));
}
async function inspect() {
  const info = await withSchool(schoolId, async (tx) => ({
    school: await tx.school.count(),
    enrollments: await tx.enrollment.count(),
    sessions: await tx.classSession.count(),
    payments: await tx.payment.findMany({
      select: { receiptNo: true, status: true, mode: true, amountPaise: true },
      orderBy: { receiptNo: "asc" },
    }),
    files: await tx.receiptFile.findMany({
      select: { pdfKey: true, kind: true, sha256: true, renderStatus: true },
      orderBy: { createdAt: "asc" },
    }),
    messages: await tx.message.findMany({
      select: { templateName: true, status: true, skipReason: true },
    }),
  }));
  assert.equal(info.school, 1);
  const { files, ...rest } = info;
  const keys = new Set();
  for (const f of files) {
    if (f.renderStatus !== "ready") continue;
    assert(f.pdfKey !== null);
    assert(f.pdfKey.startsWith(`schools/${schoolId}/receipts/`) && !f.pdfKey.includes(".."));
    assert(!keys.has(f.pdfKey));
    keys.add(f.pdfKey);
    const bytes = await readFile(join(root, f.pdfKey, "receipt.pdf"));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), f.sha256);
  }
  console.log(
    JSON.stringify({
      ...rest,
      files: files.map(({ kind, renderStatus, sha256 }) => ({ kind, renderStatus, sha256 })),
    }),
  );
}
async function inspectDemo() {
  for (const n of [1, 2]) {
    const owner = await findUserForLogin(`owner${n}@example.test`);
    assert(owner?.schoolId);
    await withSchool(owner.schoolId, async (tx) => {
      assert.equal(await tx.payment.count(), 3);
      assert.equal(await tx.payment.count({ where: { status: "void" } }), 1);
      const rows = await tx.receiptFile.findMany();
      assert.equal(rows.length, 4);
      for (const f of rows) receiptInputSchema.parse(f.renderInput);
      assert.deepEqual(
        await tx.receiptCounter.findMany({
          select: { fy: true, lastNo: true },
          orderBy: { fy: "asc" },
        }),
        [
          { fy: "2025-26", lastNo: 1 },
          { fy: "2026-27", lastNo: 2 },
        ],
      );
    });
  }
  console.log(
    "Two schools verified, each with three payments, one void, four snapshots and counters 1/2",
  );
}
try {
  if (mode === "create") await create();
  else if (mode === "inspect") await inspect();
  else if (mode === "inspect-demo") await inspectDemo();
  else throw Error("Use create, inspect or inspect-demo");
} finally {
  await disconnectDatabase();
}
