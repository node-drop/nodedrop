import type { Worker } from "bullmq";
import { setTimeout as delay } from "node:timers/promises";

/**
 * Let the current Redis blocking read and active processors finish before
 * disconnecting. Interrupting a blocking read during close can leave Bun
 * waiting for the worker loop until the process drain deadline.
 */
export async function drainWorker(worker: Pick<Worker, "pause" | "isRunning" | "close">) {
  await worker.pause(true);
  while (worker.isRunning()) await delay(50);
  await worker.close();
}
