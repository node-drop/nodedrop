import { expect, test } from "bun:test";
import { availableParallelism } from "node:os";
import { redisChannel, queueRequired, assertQueueGraph, redisConnection, redisUrl, workerConcurrency } from "./execution";

test("worker reports a usable limit, including auto mode", () => {
  expect(workerConcurrency()).toBe(5);
  expect(workerConcurrency("")).toBe(5);
  expect(workerConcurrency("3")).toBe(3);
  expect(workerConcurrency("auto")).toBe(availableParallelism());
  for (const raw of ["0", "-2", "2.5", "5workers", "bad"]) {
    expect(() => workerConcurrency(raw)).toThrow("EXECUTION_WORKER_CONCURRENCY");
  }
});

test("queue and state clients share the same Redis credentials, database and TLS", () => {
  const fields = { REDIS_HOST: "cache", REDIS_PORT: "6380", REDIS_DB: "4",
    REDIS_TLS: "true", REDIS_USERNAME: "queue", REDIS_PASSWORD: "test/@:!" };
  const connection = redisConnection(fields);
  expect(connection).toEqual({host: "cache", port: 6380, db: 4, tls: {}, username: "queue", password: "test/@:!"});
  expect(redisConnection({ REDIS_URL: redisUrl(fields), REDIS_HOST: "ignored" })).toEqual(connection);
  expect(redisConnection({REDIS_URL: "redis://[::1]:6379"}).host).toBe("::1");
  expect(() => redisConnection({REDIS_URL: "http://cache"})).toThrow();
  expect(() => redisConnection({REDIS_PORT: "0"})).toThrow();
});

test("Redis URLs round-trip literal percent signs and isolate broadcasts by database", () => {
  const fields = { REDIS_USERNAME: "dev%41", REDIS_PASSWORD: "%2F% /@:#?", REDIS_DB: "8" };
  expect(redisConnection(fields)).toMatchObject({ username: fields.REDIS_USERNAME, password: fields.REDIS_PASSWORD, db: 8 });
  expect(redisChannel("socket.io", fields)).toBe("db8:socket.io");
  expect(redisChannel("execution-events", { REDIS_URL: "redis://cache/8" })).toBe("db8:execution-events");
  expect(redisChannel("execution-events", {})).toBe("execution-events");
  for (const url of ["redis://cache/3a", "redis://cache:0", "redis://:%xx@cache/1"]) {
    expect(() => redisUrl({ REDIS_URL: url })).toThrow();
  }
});

test("dedicated production processes require an explicit Redis target", () => {
  for (const WORKER_MODE of ["api-only", "worker-only"]) {
    const env = { NODE_ENV: "production", WORKER_MODE };
    expect(() => redisConnection(env)).toThrow("REDIS_URL or REDIS_HOST");
    expect(redisConnection({ ...env, REDIS_HOST: "cache" }).host).toBe("cache");
    expect(redisConnection({ ...env, REDIS_URL: "redis://cache/10" }).db).toBe(10);
  }
  expect(redisConnection({}).host).toBe("localhost");
});

test("a client cannot opt out of server-required queue dispatch", () => {
  expect(queueRequired(false, { WORKER_MODE: "api-only" })).toBe(true);
  expect(queueRequired(false, { WORKER_MODE: "hybrid" })).toBe(false);
  expect(queueRequired(true, { WORKER_MODE: "hybrid" })).toBe(true);
});

test("reject unsupported graphs before creating a queued run", () => {
  const nodes = ["a","b","c"].map(id => ({id, type: "set"}));
  const edge = (sourceNodeId: string, targetNodeId: string) => ({sourceNodeId, targetNodeId});
  assertQueueGraph(nodes, [edge("a","b"),edge("b","c")], "a");
  for (const edges of [[], [edge("a","a")], [edge("a","b"),edge("b","c"),edge("c","b")], [edge("a","unknown")]]) {
    expect(() => assertQueueGraph(nodes, edges, "a")).toThrow();
  }
  expect(() => assertQueueGraph([{id:"a",type:"wait"}], [], "a")).toThrow();
});
