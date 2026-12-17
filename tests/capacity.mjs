import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { cpus } from "node:os";

// Run only in production-smoke's disposable project, with no other workload
// drills in progress. Drain each batch before changing the offered load.
export async function capacity({ account, sql, compose, providerKey, startHybrid, base, literal }) {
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
  if (process.argv.includes("--mixed")) {
    const webhook = crypto.randomUUID();
    const cron = "0 0 1 " + ((new Date().getUTCMonth() + 2) % 12 + 1) + " *";
    async function activate(type, parameters) {
      const flow = await account.call("workflows", { name:type, active:false, nodes:[
        node("start",type,parameters),set("tag","complete")], connections:[edge("start","tag")] });
      await account.call("workflows/"+flow.id,{active:true},[200],account.ws,"PUT");
      return flow.id;
    }
    const web = await activate("webhook-trigger",{webhookUrl:webhook,httpMethod:"POST",responseMode:"lastNode"});
    const timed = await activate("schedule-trigger",{scheduleMode:"cron",cronExpression:cron,timezone:"UTC"});
    await delay(1200);
    const triggerId = sql("SELECT id FROM trigger_jobs WHERE active AND workflow_id="+literal(timed));
    assert.ok(triggerId);
    const job = {workflowId:timed,triggerId,userId:account.user,triggerNodeId:"start",cronExpression:cron,timezone:"UTC"};
    const times = [], accepts = [];
    let throttled = 0;
    const begin = performance.now();
    for (let wave=1;wave<=15;wave++) {
      // Enqueue one real scheduler occurrence, followed by nine HTTP requests.
      compose(["exec","-T","nodedrop","bun","-"],
        'import { Queue } from "bullmq"; import { redisConnection } from "./src/config/execution";'+
        'const q = new Queue("schedule-jobs",{connection:redisConnection()});'+
        'await q.add("schedule",'+JSON.stringify(job)+',{delay:120}); await q.close(); process.exit(0);');
      const hooks = Array.from({length:2},async ()=>{
        const key = crypto.randomUUID();
        for (let attempt=0;attempt<4;attempt++) {
          const response=await fetch(base+"/webhook/"+webhook,{method:"POST",
            headers:{"content-type":"application/json","idempotency-key":key},
            body:"{}",signal:AbortSignal.timeout(20000)});
          if (response.status===429) {
            assert.equal(response.headers.get("retry-after"),"1");
            await response.body?.cancel();
            throttled++;
            await delay(1000);
            continue;
          }
          assert.equal(response.status,200);
          assert.equal((await response.json()).tag,"complete");
          return;
        }
        assert.fail("Webhook stayed throttled");
      });
      const results = await Promise.all([...[0,0,0,0,1,2,3].map(i=>run("dedicated-1",cases[i])),...hooks]);
      for (const result of results.slice(0,7)) {
        times.push(result.duration);
        accepts.push(result.acceptance);
      }
      for(let n=0;n<40;n++){
        const total = Number(sql("select count(*) from executions where status='SUCCESS'"));
        if(total===wave*10)break;
        assert.ok(n<39 && total<wave*10,"Mixed load failed to drain");
        await delay(200);
      }
    }
    const elapsed = (performance.now()-begin)/1000;
    assert.equal(sql("select count(*) from executions"),"150");
    assert.equal(sql("select count(*) from executions where workflow_id="+literal(web)),"30");
    assert.equal(sql("select count(*) from executions where workflow_id="+literal(timed)),"15");
    assert.equal(Number(sql("select count(*) from node_executions where status='SUCCESS'")),totalNodes+90);
    const stats = await account.call("system/operations");
    assert.equal(stats.processes.find(p=>p.role==="api").timings.webhook.count,30+throttled);
    assert.equal(stats.queue.counts.waiting + stats.queue.counts.delayed,0);
    console.log("Mixed", JSON.stringify({runs:150,throttled,seconds:elapsed,perSecond:150/elapsed,apiAcceptance:distribution(accepts),apiDuration:distribution(times),webhook:stats.processes.find(p=>p.role==="api").timings.webhook}));
    assert.ok(distribution(accepts)[1]<1000);
    return;
  }
  const violations = [];
  async function snapshot(mode) {
    // Let each live worker publish a sample after the last result.
    await delay(550);
    const stats = await account.call("system/operations");
    assert.ok(stats.redis.connected);
    // The first sample is live from the serving API. Heartbeats from its
    // predecessor can remain in Redis for 30 seconds after startHybrid().
    const [api, ...peers] = stats.processes;
    assert.equal(api.role, "api");
    const workers = peers.filter(p => p.role === "worker" && api.timestamp - p.timestamp < 2500);
    const processes = mode === "direct" ? [api] : [api, ...workers];
    assert.equal(processes.length, {direct:1, "dedicated-1":2, "dedicated-3":4}[mode]);
    const sum = fn => processes.reduce((total, p) => total + fn(p), 0);
    const metrics = {
      ids: processes.map(p => p.id).sort(),
      cpuMs: sum(p => (p.cpuMicros.user + p.cpuMicros.system) / 1000),
      peakMiB: sum(p => p.peakRssKiB) / 1024,
      redisBytes: stats.redis.receivedBytes + stats.redis.sentBytes,
    };
    for (const key of ["queueWait", "node", "provider", "poolWait", "persistence", "publish", "redisState", "retry"]) {
      metrics[key] = sum(p => p.timings[key]?.totalMs ?? 0);
      metrics[key + "Count"] = sum(p => p.timings[key]?.count ?? 0);
    }
    return metrics;
  }
  function delta(start, end) {
    assert.deepEqual(end.ids, start.ids, "Process changed within a measured stage");
    const d = key => {
      assert.ok(end[key] >= start[key], key + " counter reset within a measured stage");
      return end[key] - start[key];
    };
    const resources = { cpuMs: Math.round(d("cpuMs")), peakMiB: Math.round(end.peakMiB),
      redisBytes: d("redisBytes"), retries: d("retryCount"), errors: 0 };
    for (const key of ["queueWait", "provider", "node", "poolWait", "persistence", "publish", "redisState"]) {
      resources[key + "MeanMs"] = +(d(key) / Math.max(1, d(key + "Count"))).toFixed(3);
    }
    return resources;
  }
  for (const mode of ["dedicated-1", "dedicated-3", "direct"]) {
    if (mode === "dedicated-3") {
      compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "--no-deps","--scale", "nodedrop-worker=3", "-d","nodedrop-worker"]);
    }
    if (mode === "direct") await startHybrid();
    // Let new replicas publish a heartbeat before measurement.
    if (mode === "dedicated-3") await delay(1000);
    for (const graph of cases) {
      await run(mode, graph);
      for (const concurrency of [1, 10]) {
        const before = await snapshot(mode);
        const samples = [];
        const started = performance.now();
        for (let i = 0; i < 3; i++) {
          samples.push(...await Promise.all(Array.from({ length: concurrency }, () => run(mode, graph))));
        }
        const perSecond = samples.length * 1000 / (performance.now() - started);
        const timing = Object.fromEntries(["acceptance", "duration", "firstNode"].map(key =>
          [key, distribution(samples.map(row => row[key]))]));
        const label = { mode, graph: graph.name, concurrency };
        console.log("Capacity", JSON.stringify({ ...label, n: samples.length, perSecond: +perSecond.toFixed(2), ...timing, ...delta(before, await snapshot(mode)) }));
        if (timing.acceptance[1] >= 1000) violations.push(label);
        assert.equal(Number(sql("select count(*) from executions")), ids.size);
        assert.equal(Number(sql("select count(*) from node_executions")), totalNodes);
      }
    }
  }
  console.log("Verified capacity", ids.size, "distinct runs and", totalNodes, "node results");
  assert.deepEqual(violations, [], "p95 acceptance must stay below 1 second");
}
