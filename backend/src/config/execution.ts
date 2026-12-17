import { availableParallelism } from "node:os";

type Settings = Record<string, string | undefined>;

function integer(value: string, name: string, minimum: number, maximum: number) {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return parsed;
}

export function workerConcurrency(raw?: string) {
  if (raw === undefined || raw.trim() === "") return 5;
  if (raw.trim() === "auto") return Math.max(1, availableParallelism());
  return integer(raw.trim(), "EXECUTION_WORKER_CONCURRENCY", 1, Number.MAX_SAFE_INTEGER);
}

/** URL takes precedence. Share one database, authentication and TLS policy
 * between node-redis clients, ioredis and BullMQ. Never log the result. */
export function redisUrl(env: Settings = process.env) {
  if (env.REDIS_URL) {
    let url: URL;
    try {
      url = new URL(env.REDIS_URL);
      decodeURIComponent(url.username);
      decodeURIComponent(url.password);
    } catch {
      throw new Error("Invalid REDIS_URL or credential encoding");
    }
    if (!["redis:", "rediss:"].includes(url.protocol) || !url.hostname) {
      throw new Error("REDIS_URL must use redis:// or rediss:// and include a host");
    }
    integer(url.pathname.slice(1) || "0", "REDIS_DB", 0, 2147483647);
    integer(url.port || "6379", "REDIS_PORT", 1, 65535);
    return url.href;
  }
  if (env.NODE_ENV === "production" && !env.REDIS_HOST?.trim() &&
      (env.WORKER_MODE === "api-only" || env.WORKER_MODE === "worker-only")) {
    throw new Error("Dedicated processes require REDIS_URL or REDIS_HOST");
  }
  const host = env.REDIS_HOST || "localhost";
  const url = new URL(`${env.REDIS_TLS === "true" ? "rediss" : "redis"}://${host.includes(":") && !host.startsWith("[") ? "[" + host + "]" : host}`);
  url.port = String(integer(env.REDIS_PORT || "6379", "REDIS_PORT", 1, 65535));
  url.username = encodeURIComponent(env.REDIS_USERNAME || "");
  url.password = encodeURIComponent(env.REDIS_PASSWORD || "");
  url.pathname = "/" + integer(env.REDIS_DB || "0", "REDIS_DB", 0, 2147483647);
  return url.href;
}

export function redisConnection(env: Settings = process.env) {
  const url = new URL(redisUrl(env));
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: integer(url.port || "6379", "REDIS_PORT", 1, 65535),
    db: integer(url.pathname.slice(1) || "0", "REDIS_DB", 0, 2147483647),
    username: decodeURIComponent(url.username) || undefined,
    password: decodeURIComponent(url.password) || undefined,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

export const EXECUTION_QUEUE_NAME = "workflow-executions";

// Redis SELECT scopes keys, but pub/sub reaches every database on a server.
// Retain existing names for DB 0 to support upgrades without losing events.
export function redisChannel(name: string, env: Settings = process.env) {
  const { db } = redisConnection(env);
  return db === 0 ? name : "db" + db + ":" + name;
}

/** A dedicated API must never execute user workloads in-process. */
export function queueRequired(requested = false, env: Settings = process.env) {
  return env.WORKER_MODE === "api-only" || requested;
}

export { planDataFlow as assertQueueGraph } from "../services/execution/DataFlowPlan";
