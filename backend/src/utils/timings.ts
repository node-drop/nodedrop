type Metric = "acceptance" | "webhook" | "queueWait" | "node" | "provider" | "retry" | "missedSchedule" |
  "persistence" | "redisState" | "publish" | "poolWait" | "deliveryFailure" | "recovered" | "cleanup";

const counters: Partial<Record<Metric, { count: number; totalMs: number; maxMs: number }>> = {};
export function measure(key: Metric, ms = 0) {
  const stat = counters[key] ??= { count: 0, totalMs: 0, maxMs: 0 };
  stat.count++;
  stat.totalMs += Math.max(0, ms);
  stat.maxMs = Math.max(stat.maxMs, ms);
}
export function timings() { return counters; }
