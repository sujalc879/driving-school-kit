import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { registerHeartbeat, startHeartbeat } from "./heartbeat.js";
import { registerSweep, restoreSweep } from "./receipts/queue.js";
import { registerSchedule } from "./schedule.js";

it("processes a heartbeat and registers its scheduler once", async () => {
  const { queue, worker } = await startHeartbeat(`heartbeat-test-${randomUUID()}`, 200);
  try {
    await registerHeartbeat(queue, 200);
    expect(await queue.getJobSchedulersCount()).toBe(1);
    await expect.poll(() => queue.getCompletedCount(), { timeout: 5_000 }).toBeGreaterThan(0);
    const [job] = await queue.getCompleted(0, 0);
    expect(job).toMatchObject({ name: "heartbeat", data: {} });
    await registerSchedule(queue);
    await registerSchedule(queue);
    expect(await queue.getJobSchedulersCount()).toBe(2);
    await registerSweep(queue);
    await registerSweep(queue);
    expect(await queue.getJobSchedulersCount()).toBe(3);
    const scan = vi.fn(async () => {});
    await queue.removeJobScheduler("outbox.sweep");
    expect(await queue.getJobSchedulersCount()).toBe(2);
    await restoreSweep(queue, scan);
    await restoreSweep(queue, scan);
    expect(await queue.getJobSchedulersCount()).toBe(3);
    expect(scan).toHaveBeenCalledTimes(1);
  } finally {
    try {
      await worker.close();
      await queue.obliterate();
    } finally {
      await queue.close();
    }
  }
}, 15_000);
