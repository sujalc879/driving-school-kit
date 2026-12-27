import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { registerHeartbeat, signOfLife, startHeartbeat } from "./heartbeat.js";
import { registerReceiptCheck, restoreReceiptCheck } from "./push/queue.js";
import { registerSweep, restoreSweep, scanOutbox } from "./receipts/queue.js";
import { registerSchedule, restoreSchedule } from "./schedule.js";
import { registerHealth, restoreHealth } from "./whatsapp/sweep.js";

it("processes a heartbeat and registers its scheduler once", async () => {
  const { queue, worker } = await startHeartbeat(`heartbeat-test-${randomUUID()}`, 200);
  try {
    await registerHeartbeat(queue, 200);
    expect(await queue.getJobSchedulersCount()).toBe(1);
    await expect.poll(() => queue.getCompletedCount(), { timeout: 5_000 }).toBeGreaterThan(0);
    expect(Date.now() - (await stat(signOfLife)).mtimeMs).toBeLessThan(5_000);
    const [job] = await queue.getCompleted(0, 0);
    expect(job).toMatchObject({ name: "heartbeat", data: {} });
    await registerSchedule(queue);
    await registerSchedule(queue);
    expect(await queue.getJobSchedulersCount()).toBe(3);
    // 00:30 and 00:45 in India.
    const nightly = [
      ["schedule.generate", "0 19 * * *"],
      ["subscription.expire", "15 19 * * *"],
    ] as const;
    for (const [id, pattern] of nightly)
      expect(await queue.getJobScheduler(id)).toMatchObject({ pattern, tz: "UTC" });
    for (const [id] of nightly) {
      await queue.removeJobScheduler(id);
      await restoreSchedule(queue);
      expect(await queue.getJobSchedulersCount()).toBe(3);
    }
    await queue.removeJobScheduler("subscription.expire");
    await registerSweep(queue);
    await registerSweep(queue);
    expect(await queue.getJobSchedulersCount()).toBe(3);
    await registerHealth(queue);
    await registerHealth(queue);
    expect(await queue.getJobSchedulersCount()).toBe(4);
    expect(await queue.getJobScheduler("whatsapp.hourly")).toMatchObject({
      pattern: "0 * * * *",
      tz: "UTC",
    });
    // Redis lost the hourly check while the worker kept running.
    await queue.removeJobScheduler("whatsapp.hourly");
    await restoreHealth(queue);
    await restoreHealth(queue);
    expect(await queue.getJobSchedulersCount()).toBe(4);
    await queue.removeJobScheduler("whatsapp.hourly");
    await registerReceiptCheck(queue);
    expect(await queue.getJobScheduler("push.receipts")).toMatchObject({
      pattern: "*/15 * * * *",
      tz: "UTC",
    });
    await queue.removeJobScheduler("push.receipts");
    await restoreReceiptCheck(queue);
    await restoreReceiptCheck(queue);
    expect(await queue.getJobSchedulersCount()).toBe(4);
    await queue.removeJobScheduler("push.receipts");
    const receipts = vi.fn(async (_at: Date) => {});
    const reports = vi.fn(async (_at: Date) => {});
    const scan = () => scanOutbox(receipts, reports);
    await queue.removeJobScheduler("outbox.sweep");
    expect(await queue.getJobSchedulersCount()).toBe(2);
    await restoreSweep(queue, scan);
    await restoreSweep(queue, scan);
    expect(await queue.getJobSchedulersCount()).toBe(3);
    expect(receipts).toHaveBeenCalledTimes(1);
    expect(reports).toHaveBeenCalledTimes(1);
    expect(receipts.mock.calls[0]).toEqual(reports.mock.calls[0]);
    receipts.mockRejectedValueOnce(new Error());
    await expect(scan()).rejects.toThrow("Outbox scan failed");
    expect(reports).toHaveBeenCalledTimes(2);
    reports.mockRejectedValueOnce(new Error());
    await expect(scan()).rejects.toThrow("Outbox scan failed");
    expect(receipts).toHaveBeenCalledTimes(3);
  } finally {
    try {
      await worker.close();
      await queue.obliterate();
    } finally {
      await queue.close();
    }
  }
}, 15_000);
