import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { registerHeartbeat, startHeartbeat } from "./heartbeat.js";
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
  } finally {
    try {
      await worker.close();
      await queue.obliterate();
    } finally {
      await queue.close();
    }
  }
}, 15_000);
