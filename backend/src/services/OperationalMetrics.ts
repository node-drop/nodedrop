import { positiveSetting } from "./execution/Limits";
import { statfs } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, getPoolStats } from "../db/client";
import { getRedisClient } from "../config/redis";
import { timings } from "../utils/timings";

const id = randomUUID();
const key = "operations:process:";

async function sample(role: string) {
  const disk = await statfs(".");
  return {
    id, role, timestamp: Date.now(), cpuMicros: process.cpuUsage(), rssBytes: process.memoryUsage().rss,
    peakRssKiB: process.resourceUsage().maxRSS, diskFreeBytes: disk.bavail * disk.bsize,
    diskBytes: disk.blocks * disk.bsize, pool: getPoolStats(), timings: timings(),
  };
}

export function startMetrics(role: string) {
  let busy = false;
  const pulse = async () => {
    if (busy) return;
    busy = true;
    try {
      const client = await getRedisClient();
      await client.set(key + id, JSON.stringify(await sample(role)), { EX: 30 });
    } catch { /* Redis status is reported separately by readiness and the dashboard. */ }
    finally { busy = false; }
  };
  void pulse();
  setInterval(pulse, Math.max(250, positiveSetting("METRICS_INTERVAL_MS", 5000, 10000))).unref();
}

export async function operationalMetrics() {
  const processes = [await sample("api")];
  const outcomes = (await db.execute(sql`
    SELECT CASE WHEN workflow_snapshot->>'queued'='true' THEN 'queue' ELSE 'direct' END AS mode,
      status, count(*)::int AS runs, count(retry_of)::int AS retries,
      round(avg(extract(epoch from (finished_at-started_at))*1000) FILTER (WHERE finished_at>=started_at))::float8 AS "meanCompletionMs"
    FROM executions WHERE created_at > now()-interval '24 hours' GROUP BY 1,2
  `)).rows;
  const health = (await db.execute(sql`
    SELECT (SELECT extract(epoch from (now()-min(created_at)))*1000 FROM executions WHERE status='QUEUED') AS "oldestQueuedMs",
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database()
       AND state='active' AND now()-query_start>interval '1 second') AS "slowQueries",
      (SELECT count(*)::int FROM failure_subscriptions WHERE enabled AND
       (last_success IS NULL OR last_success < last_attempt) AND last_attempt IS NOT NULL) AS "unconfirmedDeliveries"
  `)).rows[0];
  const result = { processes, outcomes, health };
  try {
    const client = await getRedisClient();
    const info = await client.info("stats");
    const bytes = (label: string) => Number(info.match(new RegExp(label + ":(\\d+)"))?.[1] ?? 0);
    for await (const keys of client.scanIterator({ MATCH: key + "*", COUNT: 200 })) {
      const names = [keys].flat().filter(name => name !== key + id);
      if (names.length) for (const raw of await client.mGet(names)) if (raw) processes.push(JSON.parse(raw));
      if (processes.length >= 100) break;
    }
    const service = global.executionQueueService;
    const queue = service?.getQueue();
    const [waiting, delayed, counts, workers] = queue ? await Promise.all([
      queue.getWaiting(0, 0), queue.getDelayed(0, 0), queue.getJobCounts(), service.dedicatedWorkerCount(),
    ]) : [[], [], null, 0];
    const oldestMs = Math.max(0, ...[...waiting, ...delayed].map(job => Date.now() - job.timestamp));
    const oldestQueuedMs = Number(health.oldestQueuedMs || 0);
    return { ...result, queue: { counts, workers, oldestMs: Math.max(oldestMs, oldestQueuedMs) }, redis: { connected: true,
      receivedBytes: bytes("total_net_input_bytes"), sentBytes: bytes("total_net_output_bytes") } };
  } catch {
    return { ...result, queue: null, redis: { connected: false } };
  }
}
