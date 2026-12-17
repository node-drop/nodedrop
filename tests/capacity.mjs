import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { cpus } from "node:os";

// Run only in production-smoke's disposable project, with no other workload
// drills in progress. Drain each batch before changing the offered load.
export async function capacity({ account, sql, compose, providerKey, startHybrid }) {
  const credential = await account.call("credentials", { name: "Synthetic provider", type: "httpBasicAuth",
    data: { username: "test", password: providerKey } });
  const node = (id, type, parameters = {}) => ({ id, type, name: id, parameters, position: { x: 0, y: 0 } });
  const edge = (from, to) => ({ id: from + "-" + to, sourceNodeId: from, targetNodeId: to,
    sourceOutput: "main", targetInput: "main" });
  const set = (id, value) => node(id, "set", { includeInputData: true, values: [{ keyValue: { key: id, value } }] });
  const start = node("start", "manual-trigger");
  const steps = ["a", "b", "c"];
  const calls = steps.map(id => node(id, "http-request", { method: "GET", authentication: credential.id,
    responseFormat: "dataOnly", url: "http://test-provider:8080/latency/" + id }));
  const cases = [];
  async function fixture(name, nodes, connections, verify) {
    const flow = await account.call("workflows", { name, active: false, nodes, connections });
    cases.push({ name, id: flow.id, nodes: nodes.map(n => n.id).sort(), verify });
  }
  for (const [name, size] of [["short", 16], ["large", 65536]]) {
    const payload = "0123456789abcdef".repeat(size / 16);
    await fixture(name, [start, set("payload", payload), set("tag", "transformed")],
      [edge("start", "payload"), edge("payload", "tag")], output => {
        const last = output("tag");
        assert.ok(last.length === 1 && last[0].json.payload === payload && last[0].json.tag === "transformed",
          name + " transform mismatch");
      });
  }
  await fixture("join", [start, ...calls, node("join", "merge", { mode: "append", waitForAll: true })],
    steps.flatMap(id => [edge("start", id), edge(id, "join")]),
    output => assert.deepEqual(output("join").map(item => item.json.step), steps));
  await fixture("serial", [start, ...calls], [edge("start", "a"), edge("a", "b"), edge("b", "c")],
    output => steps.forEach(id => assert.equal(output(id)[0].json.step, id)));

  const ids = new Set();
  let totalNodes = 0;
  async function run(mode, graph) {
    const begin = performance.now();
    const job = await account.call("executions", { workflowId: graph.id, triggerNodeId: "start" });
    const acceptance = performance.now() - begin;
    assert.equal(job.status, mode === "direct" ? "started" : "queued");
    assert.ok(job.executionId && !ids.has(job.executionId));
    ids.add(job.executionId);
    for (let n = 0; n < 120; n++) {
      await delay(100);
      const result = await account.call("executions/" + job.executionId);
      if (["QUEUED", "RUNNING"].includes(result.status)) continue;
      const duration = performance.now() - begin;
      assert.equal(result.status, "SUCCESS");
      const rows = result.nodeExecutions;
      assert.deepEqual(rows.map(row => row.nodeId).sort(), graph.nodes);
      assert.ok(rows.every(row => row.status === "SUCCESS"));
      graph.verify(id => rows.find(row => row.nodeId === id).outputData.main);
      totalNodes += rows.length;
      const firstNode = Math.min(...rows.map(row => Date.parse(row.startedAt))) - Date.parse(result.startedAt);
      assert.ok(Number.isFinite(firstNode));
      return { acceptance, duration, firstNode };
    }
    assert.fail("Queue did not drain before deadline");
  }
  const distribution = values => {
    values.sort((a, b) => a - b);
    return [0.50, 0.95, 0.99].map(q => Math.round(values[Math.ceil(q * values.length) - 1]));
  };
  console.log("CPU", cpus()[0]?.model, cpus().length, "logical cores");
  const violations = [];
  for (const mode of ["dedicated-1", "dedicated-3", "direct"]) {
    if (mode === "dedicated-3") {
      compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "--scale", "nodedrop-worker=3", "-d"]);
    }
    if (mode === "direct") await startHybrid();
    for (const graph of cases) {
      await run(mode, graph);
      for (const concurrency of [1, 10]) {
        const samples = [];
        const started = performance.now();
        for (let i = 0; i < 3; i++) {
          samples.push(...await Promise.all(Array.from({ length: concurrency }, () => run(mode, graph))));
        }
        const perSecond = samples.length * 1000 / (performance.now() - started);
        const timing = Object.fromEntries(["acceptance", "duration", "firstNode"].map(key =>
          [key, distribution(samples.map(row => row[key]))]));
        const label = { mode, graph: graph.name, concurrency };
        console.log("Capacity", JSON.stringify({ ...label, n: samples.length, perSecond: +perSecond.toFixed(2), ...timing }));
        if (timing.acceptance[1] >= 1000) violations.push(label);
        assert.equal(Number(sql("select count(*) from executions")), ids.size);
        assert.equal(Number(sql("select count(*) from node_executions")), totalNodes);
      }
    }
  }
  console.log("Verified", ids.size, "distinct runs and", totalNodes, "node results");
  assert.deepEqual(violations, [], "p95 acceptance must stay below 1 second");
}
