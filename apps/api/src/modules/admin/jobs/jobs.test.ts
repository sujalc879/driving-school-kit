import { randomUUID } from "node:crypto";
import { withPlatform } from "@ds/db";
import { failedJobsSchema, jobQueueSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { Queue, UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import { expect, it, vi } from "vitest";
import { adminFixture } from "../fixtures.js";
import { bullJobs, type JobReader, type StoredJob } from "./reader.js";

const counts = { whatsapp: 30, push: 1, receipts: 0, reports: 0, classroom: 2 };
const jobs = {
  counts: vi.fn<JobReader["counts"]>(async () => counts),
  failed: vi.fn<JobReader["failed"]>(async () => []),
  oldestWaiting: vi.fn<JobReader["oldestWaiting"]>(async () => null),
  close: vi.fn(async () => {}),
} satisfies JobReader;
const { call } = adminFixture({ jobs });
const list = async (query = "") =>
  failedJobsSchema.parse((await call("GET", `jobs${query}`)).json());
const stored = (name: string, data: unknown, id = randomUUID() as string): StoredJob => ({
  id,
  name,
  data,
  tries: 3,
  failedAt: now(),
});

it("lists failed jobs by ID and names their school", async () => {
  const schoolId = randomUUID();
  await withPlatform((tx) =>
    tx.school.create({ data: { id: schoolId, name: "Job school", receiptPrefix: "JOB" } }),
  );
  const recordId = randomUUID();
  const known = [
    ["whatsapp.send", { schoolId, messageId: recordId }],
    ["whatsapp.inbound", { schoolId, callbackId: recordId }],
    ["whatsapp.connect", { schoolId, attemptId: recordId }],
    ["push.send", { schoolId, eventId: recordId }],
    ["receipt.render", { schoolId, receiptFileId: recordId }],
    ["report.export", { schoolId, exportId: recordId }],
    ["schedule.generate", { schoolId, enrollmentId: recordId }],
  ] as const;
  jobs.failed.mockResolvedValueOnce(known.map(([name, data]) => stored(name, data, `job-${name}`)));
  const page = await list("?queue=push");
  expect(jobs.failed).toHaveBeenLastCalledWith("push", 0, 25);
  expect(page).toEqual({
    counts,
    items: known.map(([task]) => ({
      id: `job-${task}`,
      task,
      schoolId,
      schoolName: "Job school",
      recordId,
      tries: 3,
      failedAt: now().toISOString(),
    })),
    nextPage: null,
  });

  // Work for all schools at once names no record.
  const everyone = ["nightly", "subscription.expire", "push.receipts", "outbox.sweep"];
  jobs.failed.mockResolvedValueOnce(everyone.map((name) => stored(name, {})));
  expect((await list("?queue=classroom")).items).toMatchObject(
    everyone.map((task) => ({ task, schoolId: null, schoolName: null, recordId: null })),
  );
});

it("shows nothing of a payload it doesn't know", async () => {
  const secret = "ExponentPushToken[private]";
  const schoolId = randomUUID();
  jobs.failed.mockResolvedValueOnce([
    stored("push.send", { schoolId, eventId: secret }),
    stored("push.send", { schoolId, eventId: randomUUID(), token: secret }),
    stored("nightly", { token: secret }),
    stored(secret, { schoolId, eventId: randomUUID() }),
    stored("whatsapp.send", secret),
  ]);
  const response = await call("GET", "jobs");
  expect(response.body).not.toContain("private");
  for (const item of failedJobsSchema.parse(response.json()).items)
    expect(item).toMatchObject({ task: "unknown", schoolId: null, recordId: null });
});

it("pages through long lists and says when Redis is down", async () => {
  jobs.failed.mockResolvedValueOnce(Array.from({ length: 26 }, () => stored("nightly", {})));
  const first = await list();
  expect(first.items).toHaveLength(25);
  expect(first.nextPage).toBe(1);
  expect((await list("?page=1")).nextPage).toBeNull();
  expect(jobs.failed).toHaveBeenLastCalledWith("whatsapp", 25, 50);
  jobs.counts.mockRejectedValueOnce(new Error("redis://user:password@host failed"));
  const down = await call("GET", "jobs");
  expect(down.statusCode).toBe(503);
  expect(down.json().error).toEqual({
    code: "SERVICE_UNAVAILABLE",
    message: "The job list is unavailable. Try again later.",
    details: {},
  });
});

it("reads the jobs that BullMQ kept, and changes nothing", async () => {
  const prefix = `jobs-test-${randomUUID()}`;
  const url = process.env.REDIS_URL ?? "";
  const connection = { url };
  const queue = new Queue("push", { connection, prefix });
  const worker = new Worker(
    "push",
    async () => {
      throw new UnrecoverableError("Push was refused");
    },
    { connection, prefix },
  );
  const reader = bullJobs(url, prefix);
  try {
    const data = { schoolId: randomUUID(), eventId: randomUUID() };
    for (const jobId of ["first", "second"]) {
      await queue.add("push.send", data, { jobId, attempts: 3, removeOnFail: false });
      await expect.poll(() => queue.getJobState(jobId)).toBe("failed");
    }
    expect(await reader.counts()).toEqual({
      ...Object.fromEntries(jobQueueSchema.options.map((name) => [name, 0])),
      push: 2,
    });
    const found = await reader.failed("push", 0, 25);
    expect(found.map((job) => job.id)).toEqual(["second", "first"]);
    expect(found[0]).toMatchObject({ name: "push.send", data, tries: 1 });
    expect(found[0]?.failedAt).toBeInstanceOf(Date);
    expect(await reader.failed("push", 1, 25)).toHaveLength(1);
    expect(await queue.getFailedCount()).toBe(2);
    // Nobody takes the next jobs. The oldest one says for how long.
    await worker.close();
    expect(await reader.oldestWaiting("push")).toBeNull();
    const since = Date.parse("2027-01-04T00:00:00Z");
    for (const minutes of [0, 5])
      await queue.add("push.send", data, { timestamp: since + minutes * 60_000 });
    expect(await reader.oldestWaiting("push")).toEqual(new Date(since));
    // It opens a new connection after it was closed.
    await reader.close();
    expect((await reader.counts()).push).toBe(2);
  } finally {
    await reader.close();
    await worker.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
  // Nothing of the test stays behind in a shared Redis.
  const redis = new Redis(url);
  expect(await redis.keys(`${prefix}:*`)).toEqual([]);
  await redis.quit();
}, 15_000);

it("gives up quickly when Redis can't be reached", async () => {
  const reader = bullJobs("redis://127.0.0.1:1");
  await expect(reader.counts()).rejects.toThrow();
  await reader.close();
}, 10_000);
