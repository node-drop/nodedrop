import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { cpus } from "node:os";

// Only called with the ephemeral Compose project's authenticated account.
export async function pilot({ account, sql, compose, restore, startHybrid, providerKey }) {
  const shape = {
    name: "Pilot", active: false, nodes: [
      { id: "start", type: "manual-trigger", name: "Start", position: { x: 0, y: 0 }, parameters: {} },
      ...["a", "b"].map((id, i) => ({
        id, type: "set", name: "Set " + id, position: { x: 200 * (i + 1), y: 0 },
        parameters: { includeInputData: true, values: [{ keyValue: { key: id, value: id + "-result" } }] },
      })),
    ],
    connections: ["start", "a"].map((from, i) => ({
      id: "edge" + i, sourceNodeId: from, targetNodeId: i ? "b" : "a", sourceOutput: "main", targetInput: "main",
    })),
  };
  const flow = await account.call("workflows", shape);
  const marker = providerKey;
  const credential = await account.call("credentials", {
    name: "Recovery credential", type: "httpBasicAuth", data: { username: "test", password: marker },
  });
  async function checkCredential() {
    const result = await account.call("credentials/test-saved", { credentialId: credential.id });
    assert.ok(result.success && !JSON.stringify(result).includes(marker));
  }
  await checkCredential();
  const restoredFlow = await account.call("workflows", {
    ...shape, name:"Recovered local provider",
    nodes:[shape.nodes[0],{...shape.nodes[1],type:"http-request", parameters:{
      method:"GET", authentication:credential.id, url:"http://test-provider:8080/restored", responseFormat:"dataOnly",
    }},shape.nodes[2]],
  });
  let outage;
  const ids = new Set();
  async function run(mode) {
    const start = performance.now();
    const job = await account.call("executions", { workflowId: flow.id, triggerNodeId: "start" });
    const acceptance = performance.now() - start;
    assert.equal(job.status, mode === "direct" ? "started" : "queued");
    assert.ok(!ids.has(job.executionId));
    ids.add(job.executionId);
    for (let i = 0; i < 200; i++) {
      await delay(50);
      const result = await account.call("executions/" + job.executionId);
      if (["QUEUED", "RUNNING"].includes(result.status)) continue;
      const duration = performance.now() - start;
      assert.equal(result.status, "SUCCESS");
      const nodes = result.nodeExecutions;
      assert.deepEqual(nodes.map(n => n.nodeId).sort(), ["a", "b", "start"]);
      assert.ok(nodes.every(n => n.status === "SUCCESS"));
      assert.deepEqual(nodes.find(n => n.nodeId === "b").outputData.main,
        [{ json: { a: "a-result", b: "b-result" } }]);
      return { acceptance, duration, firstNode: Math.min(...nodes.map(n => Date.parse(n.startedAt))) - Date.parse(result.startedAt) };
    }
    assert.fail("Execution did not drain within pilot deadline");
  }
  const distribution = values => {
    values.sort((a,b) => a - b);
    return [0.50, 0.95, 0.99].map(q => Math.round(values[Math.ceil(values.length * q) - 1]));
  };
  console.log("CPU", cpus()[0]?.model, "logical cores", cpus().length);
  for (const mode of ["dedicated-1", "dedicated-3", "direct"]) {
    if (mode === "dedicated-3") {
      compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "--scale", "nodedrop-worker=3", "-d"]);
    }
    if (mode === "direct") await startHybrid();
    await run(mode); // warm-up
    if (mode === "dedicated-3") {
      await checkCredential();
      const provider = await account.call("executions",{workflowId:restoredFlow.id,triggerNodeId:"start"});
      assert.ok(provider.executionId && !ids.has(provider.executionId));
      ids.add(provider.executionId);
      for (let n=0;n<100;n++) {
        const result = await account.call("executions/"+provider.executionId);
        if (result.status==="SUCCESS") {
          assert.equal(result.nodeExecutions.find(row=>row.nodeId==="a").outputData.main[0].json.verified,"destination-credential");
          console.log("PASS restored credential authenticated to local provider");
          break;
        }
        assert.ok(n<99 && ["RUNNING","QUEUED"].includes(result.status));
        await delay(150);
      }
      const elapsed = Date.now() - outage;
      assert.ok(elapsed < 1800000);
      assert.equal(compose(["exec", "-T", "redis", "redis-cli", "-n", "10",
        "exists", "bull:workflow-executions:meta"]), "1");
      assert.ok(!compose(["logs", "--no-color", "nodedrop", "nodedrop-worker"]).includes(marker));
      console.log("Restored login session, saved credential validation and successful workflow in ms", elapsed);
    }
    for (const concurrency of [1, 10]) {
      const samples = [];
      const started = performance.now();
      for (let repetition = 0; repetition < 3; repetition++) {
        const batch = await Promise.all(Array.from({ length: concurrency }, () => run(mode)));
        samples.push(...batch);
      }
      const rate = samples.length * 1000 / (performance.now() - started);
      const timing = Object.fromEntries(["acceptance", "duration", "firstNode"].map(key =>
        [key, distribution(samples.map(row => row[key]))]));
      console.log("Pilot", JSON.stringify({ mode, concurrency, n: samples.length, perSecond: +rate.toFixed(2), ...timing }));
      assert.ok(timing.acceptance[1] < 1000, "p95 acceptance must stay below 1 second");
      assert.equal(Number(sql("select count(*) from executions where status='SUCCESS'")),ids.size);
      assert.equal(Number(sql("select count(*) from executions")), ids.size);
      assert.equal(Number(sql("select count(*) from node_executions")),ids.size * 3);
    }
    if (mode === "dedicated-1") outage = await restore(flow, ids.size);
  }
  console.log("PASS pilot", ids.size, "distinct runs, no missing or duplicate records");
}
