import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { inspectServices, notifyChanges } from "../ops/health-monitor.mjs";

export async function alertDrill({ account, compose, base, stateFile }) {
  const local = port => {
    const address = compose(["port", "mailpit", String(port)]);
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    return address;
  };
  const settings = { SMTP_HOST: "127.0.0.1", SMTP_PORT: local(1025).split(":")[1],
    SMTP_REQUIRE_TLS: "false", SMTP_FROM: "test@example.com", ALERT_TO: process.env.ALERT_TO || "admin@example.com",
    ALERT_STATE: stateFile, MAX_PENDING: "2" };
  const inbox = "http://" + local(8025) + "/api/v1/messages";
  async function check(expected, total) {
    for (let i = 0; i < 15; i++) {
      const metrics = {};
      const sample = await inspectServices(base, compose, settings, metrics);
      const active = Object.keys(sample).filter(key => sample[key]).sort();
      if (JSON.stringify(active) === JSON.stringify(expected)) {
        assert.equal(metrics.api.ready, !sample.readiness);
        assert.ok(metrics.queue.pending >= 0);
        if (!sample.workers) {
          assert.ok(metrics.workers.length > 0);
          for (const worker of metrics.workers) {
            assert.ok(worker.workerId && worker.healthy && worker.ageMs >= 0 && worker.ageMs < 30000);
            assert.equal(worker.revision, metrics.api.revision);
            assert.equal(worker.version, metrics.api.version);
          }
        }
        if (total === 0) console.log("Monitor initial sample", JSON.stringify(metrics));
        await notifyChanges(sample, settings);
        await notifyChanges(sample, settings);
        for (let attempt = 0; attempt < 20; attempt++) {
          const result = await (await fetch(inbox, { signal: AbortSignal.timeout(3000) })).json();
          if (result.total === total) {
            assert.ok(result.messages.every(m => m.To.length === 1 && m.To[0].Address === settings.ALERT_TO));
            return result.messages.map(m => m.Subject).sort();
          }
          await delay(150);
        }
        assert.fail("Wrong alert count for " + expected);
      }
      if (i === 14) assert.deepEqual(active, expected);
      await delay(500);
    }
  }
  await check([], 0);
  const flow = await account.call("workflows", {
    name: "Alert drill", active: false, connections: [],
    nodes: [{ id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } }],
  });
  compose(["stop", "nodedrop-worker"]);
  await check(["workers"], 1);
  for (let i = 0; i < 2; i++) {
    const job = await account.call("executions", { workflowId: flow.id, triggerNodeId: "start" });
    assert.equal(job.status, "queued");
  }
  await check(["queue", "workers"], 2);
  compose(["start", "nodedrop-worker"]);
  await check([], 4);
  compose(["stop", "redis"]);
  try {
    await check(["readiness"], 5);
  } finally {
    compose(["start", "redis"]);
  }
  const subjects = await check([], 6);
  assert.deepEqual(subjects, ["queue", "workers", "readiness"].flatMap(name =>
    ["NodeDrop alert - " + name, "NodeDrop resolved - " + name]).sort());
  console.log("PASS Mailpit received three alerts and three resolutions, no duplicates on repeated samples");
}
