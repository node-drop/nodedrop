import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// The production smoke harness only supplies disposable PostgreSQL and Redis instances.
export async function retention({ a, sql, exec }) {
  const flow = await a.call("workflows", {
    name: "Retention exercise",
    active: false,
    nodes: [{ id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } }],
    connections: [],
  });
  const cli = (...args) => exec("redis", "redis-cli", "--raw", ...args);
  const count = () => Number(sql("select count(*) from executions"));
  const seen = new Set();
  for (let round = 0; round < 30; round++) {
    const batch = await Promise.all(
      Array.from({ length: 10 }, () =>
        a.call("executions", {
          workflowId: flow.id,
          triggerNodeId: "start",
          triggerData: { payload: "x".repeat(8192) },
        }),
      ),
    );
    for (const row of batch) {
      assert.ok(row.executionId && !seen.has(row.executionId));
      seen.add(row.executionId);
    }
    const done = () => Number(sql("select count(*) from executions where status='SUCCESS'"));
    for (let n = 0; n < 40 && done() !== 10; n++) await delay(200);
    assert.equal(done(), 10);
    assert.equal(sql("select count(*) from node_executions where status='SUCCESS'"), "10");
    const queue = Number(cli("zcard", "bull:workflow-executions:completed"));
    assert.ok(queue <= 12);
    sql("UPDATE executions SET finished_at=now()-interval '31 days';");
    for (let n = 0; n < 40 && count() !== 0; n++) await delay(200);
    assert.equal(count(), 0);
    assert.equal(sql("select count(*) from node_executions"), "0");
    await delay(1100);
    const keys = Number(cli("dbsize"));
    const used = Number(cli("info", "memory").match(/used_memory:(\d+)/)[1]);
    const logs = exec("nodedrop", "sh", "-c", "du -sk logs | cut -f1");
    const bytes = sql(
      "select pg_total_relation_size('executions')+pg_total_relation_size('node_executions')",
    );
    console.log("Soak", JSON.stringify({ round, queue, keys, used, logs, bytes }));
  }
  assert.equal(seen.size, 300);
  await delay(63000);
  assert.equal(cli("--scan", "--pattern", "socket:buffer:*"), "");
  assert.equal(cli("--scan", "--pattern", "execution:*"), "");
  console.log("Final Redis keys", cli("dbsize"));
  console.log("PASS 300 runs, 30 retention windows, bounded queue and no orphan nodes");
}
