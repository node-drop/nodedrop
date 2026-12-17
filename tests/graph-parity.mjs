import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";

export async function verifyParity({ a, sql, literal, startHybrid, compose, providerKey }) {
  const marker = randomUUID();
  const credential = await a.call("credentials", { name: "Synthetic API", type: "httpBasicAuth",
    data: { username: "test", password: providerKey } });
  const node = (id, type, parameters = {}) => ({ id, type, name: id, parameters, position: { x: 0, y: 0 } });
  const edge = (from, to, port = "main") => ({ id: from + "-" + port + "-" + to, sourceNodeId: from,
    targetNodeId: to, sourceOutput: port, targetInput: "main" });
  const set = (id, value = id + "-result") => node(id, "set", { includeInputData: true,
    values: [{ keyValue: { key: id, value } }] });
  const start = node("start", "manual-trigger");
  const join = node("join", "merge", { mode: "append", waitForAll: true });
  const write = node("write", "http-request", { method: "POST", authentication: credential.id,
    url: "http://test-provider:8080/effect" });
  const chain = { nodes: [start, set("first"), set("last")], connections: [edge("start", "first"), edge("first", "last")] };
  for (const graph of [
    { connections: [] },
    { connections: [edge("start", "first"), edge("first", "last"), edge("last", "first")] },
    ...["if-else", "wait", "loop", "switch"].map(type => ({ nodes: [start, node("first", type), set("last")] })),
  ]) {
    const blocked = await a.call("workflows", { name: "Invalid graph", active: false, ...chain, ...graph });
    await a.call("executions", { workflowId: blocked.id, triggerNodeId: "start" }, [422]);
    assert.equal(sql("select count(*) from executions where workflow_id=" + literal(blocked.id)), "0");
  }
  console.log("Verified unsupported dedicated graphs rejected before creating a run");

  const fixtures = [
    { name: "chain", ...chain, expected: { last: [{ json: { first: "first-result", last: "last-result" } }] } },
    { name: "join", nodes: [start, set("left"), set("right"), join, write],
      connections: [edge("start", "left"), edge("start", "right"), edge("right", "join"),
        edge("left", "join"), edge("join", "write")],
      expected: { join: [{ json: { right: "right-result" } }, { json: { left: "left-result" } }] } },
  ];
  for (const type of ["if-else", "switch"]) {
    const condition = value => ({ key: "seed", expression: "equal", value });
    const binary = type === "if-else";
    const gate = node("gate", type, binary
      ? { mode: "simple", condition: condition(marker) }
      : { mode: "rules", rules: [{ condition: condition("no") }, { condition: condition(marker) }] });
    fixtures.push({ name: type, nodes: [start, set("seed", marker), gate, set("left"), set("right"), join, write],
      connections: [edge("start", "seed"), edge("seed", "gate"), edge("gate", "left", binary ? "false" : "output0"),
        edge("gate", "right", binary ? "true" : "output1"), edge("left", "join"), edge("right", "join"), edge("join", "write")],
      skipped: ["left"], expected: { join: [{ json: { seed: marker, right: "right-result" } }] } });
  }

  fixtures.push({
    name: "loop", nodes: [start, node("repeat", "loop", { loopOver: "repeat", repeatTimes: 3, batchSize: 2 }),
      write, set("done")],
    connections: [edge("start", "repeat"), edge("repeat", "write", "loop"), edge("repeat", "done", "done")],
    expected: { done: [{ json: { completed: true, totalIterations: 3, done: "done-result" } }] },
  });

  const writes = () => (compose(["logs", "--no-color", "test-provider"]).match(/effect-accepted/g) || []).length;
  const wait = async (id, terminal) => {
    for (let i = 0; i < 80; i++) {
      await delay(250);
      const result = await a.call("executions/" + id);
      if (["QUEUED", "RUNNING"].includes(result.status)) continue;
      assert.equal(result.status, terminal, "Node states " + result.nodeExecutions.map(n => n.nodeId + "=" + n.status));
      return result.nodeExecutions.map(({ nodeId, status, inputData, outputData }) =>
        ({ nodeId, status, inputData, outputData })).sort((a,b) => a.nodeId.localeCompare(b.nodeId));
    }
    assert.fail("Execution timed out");
  };
  const flows = [];
  for (const { name, nodes, connections } of fixtures) {
    flows.push(await a.call("workflows", { name, active: false, nodes, connections }));
  }
  const baseline = new Map();
  for (const mode of ["dedicated", "direct", "embedded"]) {
    if (mode === "direct") await startHybrid();
    const execute = async workflowId => {
      const run = await a.call("executions", { workflowId, triggerNodeId: "start",
        triggerData: { example: "synthetic" }, options: { useQueue: mode === "embedded" } });
      assert.equal(run.status, mode === "direct" ? "started" : "queued");
      return run.executionId;
    };
    for (const [i, fixture] of fixtures.entries()) {
      const before = writes();
      const records = await wait(await execute(flows[i].id), "SUCCESS");
      const ids = fixture.nodes.map(n => n.id).filter(id => !fixture.skipped?.includes(id)).sort();
      if (fixture.name === "loop") {
        ids.push("repeat", "repeat", "write");
        ids.sort();
        const calls = records.filter(record => record.nodeId === "repeat");
        assert.deepEqual(calls.map(record => record.outputData.branches.loop.length).sort(), [0, 1, 2]);
        assert.equal(calls.filter(record => record.outputData.branches.done.length).length, 1);
      }
      assert.deepEqual(records.map(r => r.nodeId), ids, mode + " " + fixture.name);
      assert.ok(records.every(r => r.status === "SUCCESS"));
      for (const [id, expected] of Object.entries(fixture.expected)) {
        assert.deepEqual(records.find(row => row.nodeId === id).outputData.main, expected);
      }
      assert.equal(writes() - before, ids.filter(id => id === "write").length);
      if (mode === "dedicated") baseline.set(fixture.name, records);
      else assert.deepEqual(records, baseline.get(fixture.name));
      console.log("Verified", mode, fixture.name, ids.join(","));
    }
    const flaky = node("flaky", "http-request", { method: "GET", authentication: credential.id,
      url: "http://test-provider:8080/once-" + mode });
    const flow = await a.call("workflows", { name: "Retry", active: false, nodes: [start, flaky, write],
      connections: [edge("start", "flaky"), edge("flaky", "write")] });
    const before = writes();
    const original = await execute(flow.id);
    const failed = await wait(original, "ERROR");
    assert.deepEqual(failed.map(r => r.nodeId + "=" + r.status), ["flaky=ERROR", "start=SUCCESS"]);
    assert.equal(writes(), before);
    const retry = await a.call("executions/" + original + "/retry", {});
    assert.equal(retry.retryOf, original);
    assert.equal(retry.status, mode === "direct" ? "started" : "queued");
    const result = await wait(retry.executionId, "SUCCESS");
    assert.deepEqual(result.map(r => r.nodeId), ["flaky", "start", "write"]);
    assert.equal(writes(), before + 1);
    console.log("Verified", mode, "failure and retry with one provider write");
  }
  assert.ok(!compose(["logs", "--no-color", "nodedrop", "nodedrop-worker"]).includes(marker), "Workflow marker in logs");
  console.log("PASS direct, embedded and dedicated chain, ordered join, inactive branches, batched loop, failure and retry");
}
