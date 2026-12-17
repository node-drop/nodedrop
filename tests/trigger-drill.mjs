import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";

export async function verifyTriggers({ a, sql, literal, compose, base, providerKey, account }) {
  const marker = randomUUID();
  const parameters = { values: [
    { keyValue: { key: "last", value: "$vars.example" } },
    { keyValue: { key: "local", value: "$local.example" } },
  ] };
  await a.call("variables", { key: "example", value: marker });
  const flow = (type, options) => a.call("workflows", {
    name: type + " drill", active: false, nodes: [
      { id: "start", type, name: "Start", parameters: options, position: { x: 0, y: 0 } },
      { id: "last", type: "set", name: "Last", parameters, position: { x: 120, y: 0 } },
    ],
    connections: [{ id: "edge", sourceNodeId: "start", targetNodeId: "last", sourceOutput: "main", targetInput: "main" }],
  });
  const queued = () => Number(compose(["exec", "-T", "redis", "redis-cli", "llen", "bull:workflow-executions:wait"]));
  async function until(fn, expected) {
    for (let i = 0; i < 50; i++) {
      if (fn() === expected) return;
      await delay(160);
    }
    assert.equal(fn(), expected);
  }
  function workerTrace(run) {
    const host = compose(["exec", "-T", "nodedrop-worker", "hostname"]);
    const logs = compose(["exec", "-T", "nodedrop-worker", "cat", "logs/combined.log"]);
    assert.ok(logs.split("\n").some(l => l.includes(run) && l.includes(host)), "Missing worker execution ID");
  }
  async function completed(id) {
    const where = " from executions where workflow_id=" + literal(id);
    await until(() => sql("select status" + where), "SUCCESS");
    const run = sql("select id" + where);
    const result = await a.call("executions/" + run);
    assert.equal(result.nodeExecutions.length, 2);
    workerTrace(run);
    return run;
  }

  const webhook = randomUUID();
  const secret = randomUUID();
  const web = await flow("webhook-trigger", { webhookUrl: webhook, httpMethod: "POST",
    responseMode: "lastNode", options: { saveRequestLogs: true } });
  await a.call("variables", { key: "example", scope: "LOCAL", workflowId: web.id, value: "hook-local" });
  await a.call("workflows/" + web.id, { active: true }, [200], a.ws, "PUT");
  await delay(1000);
  const deliver = (value = secret) => fetch(base + "/webhook/" + webhook + "?private=" + secret, {
    method: "POST", headers: { "content-type": "application/json", "x-fixture": secret, "idempotency-key": marker },
    body: JSON.stringify({ private: value }), signal: AbortSignal.timeout(35000),
  });
  const response = await deliver();
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.last, marker);
  assert.equal(data.local, "hook-local");
  await completed(web.id);
  console.log("PASS live HTTP webhook with worker last-node response");

  const records = (await a.call("webhook-logs")).logs;
  assert.equal(records.length, 1);
  assert.equal(records[0].workspaceId, a.ws);
  assert.ok(!JSON.stringify(records).includes(secret));
  assert.ok(!sql("select row_to_json(l)::text from webhook_request_logs l").includes(secret), "Marker in stored logs");
  const replay = await deliver();
  assert.equal((await replay.json()).duplicate, true);
  assert.equal(sql("select count(*) from executions where workflow_id='" + web.id + "'"), "1");
  const conflict = await deliver("different");
  assert.equal(conflict.status,409);
  const opLogs = compose(["logs", "--no-color", "nodedrop", "nodedrop-worker"]) +
    compose(["exec", "-T", "nodedrop", "cat", "logs/combined.log"]);
  assert.ok(!opLogs.includes(secret), "Private marker in runtime logs");
  console.log("PASS webhook request metadata excluded headers, query and body markers");

  const cron = "0 0 1 " + ((new Date().getUTCMonth() + 2) % 12 + 1) + " *";
  const schedule = await flow("schedule-trigger", { scheduleMode: "cron", cronExpression: cron, timezone: "UTC" });
  await a.call("workflows/" + schedule.id, { active: true }, [200], a.ws, "PUT");
  const id = literal(schedule.id);
  await until(() => sql("select count(*) from trigger_jobs where active and workflow_id=" + id), "1");
  const schedulers = () => compose(["exec", "-T", "redis", "redis-cli", "zcard", "bull:schedule-jobs:repeat"]);
  await until(schedulers, "1");
  const triggerId = sql("select id from trigger_jobs where workflow_id=" + id);
  const job = { workflowId: schedule.id, triggerId, userId: a.user, triggerNodeId: "start",
    cronExpression: cron, timezone: "UTC" };
  compose(["stop", "nodedrop-worker"]);
  compose(["exec", "-T", "nodedrop", "bun", "-"],
    'import { Queue } from "bullmq"; import { redisConnection } from "./src/config/execution";' +
    'const queue = new Queue("schedule-jobs", {connection:redisConnection()});' +
    'await queue.add("schedule", ' + JSON.stringify(job) + '); await queue.close(); process.exit(0);');
  await until(queued, 1);
  assert.equal(sql("select status from executions where workflow_id=" + id), "QUEUED");
  const draft = await flow("manual-trigger", {});
  const single = await a.call("executions", { workflowId: draft.id, nodeId: "last", mode: "single",
    inputData: { text: "single" }, options: { useQueue: false } });
  assert.equal(single.status, "queued");
  const progress = "executions/" + single.executionId + "/progress";
  assert.equal((await a.call(progress)).status, "queued");
  const stopped = await a.call("executions", { workflowId: draft.id, nodeId: "last", mode: "single" });
  const transient = "executions/" + stopped.executionId;
  await a.call(transient + "/cancel", {});
  assert.equal((await a.call(transient + "/progress")).singleNodeResult.status, "cancelled");
  await a.call(transient + "/cancel", {}, [409]);
  const editor = await flow("manual-trigger", {});
  const payload = { workflowId: editor.id, triggerNodeId: "start", workflowData: {
    nodes: editor.nodes, connections: editor.connections,
  }, options: { useQueue: false } };
  // Exercise an authenticated editor socket inside the disposable API. No
  // session token is returned to the runner or passed on the command line.
  const socketScript = [
    'import { io } from "socket.io-client";',
    'import { db } from "./src/db/client";',
    'import { sessions } from "./src/db/schema/auth";',
    'import { eq } from "drizzle-orm";',
    'const row = await db.query.sessions.findFirst({where:eq(sessions.userId,' + JSON.stringify(a.user) + ')});',
    'const client = io("http://127.0.0.1:5678",{transports:["websocket"], auth:{token:row.token},reconnection:false});',
    'const start = await client.timeout(6000).emitWithAck("start-workflow-execution",' + JSON.stringify(payload) + ');',
    'if (!start.success) process.exit(1);',
    'const done = new Set(); const ids = [start.executionId,' + JSON.stringify(single.executionId) + '];',
    'client.on("execution-event", e => { if(e.type==="completed" && ids.includes(e.executionId)) done.add(e.executionId);',
    'if (done.size===2) Bun.write("/tmp/editor-results","done").then(()=>process.exit(0)); });',
    'for (const id of ids) { if (!(await client.timeout(6000).emitWithAck("subscribe-execution",id)).success) process.exit(1); }',
    'await Bun.write("/tmp/editor-results",start.executionId); setTimeout(()=>process.exit(1),45000);',
  ].join("\n");
  compose(["exec", "-d", "-T", "nodedrop", "bun", "-e", socketScript]);
  const socketResult = () => compose(["exec", "-T", "nodedrop", "sh", "-c",
    "if test -f /tmp/editor-results; then cat /tmp/editor-results; fi"]);
  await until(queued, 3);
  const editorId = sql("select id from executions where workflow_id=" + literal(editor.id) + " and status='QUEUED'");
  assert.ok(editorId);
  await until(socketResult, editorId);
  const preview = a.call("nodes/set/execute", { parameters, inputData: { main: [{ json: {} }] } });
  await until(queued, 4);
  compose(["start", "nodedrop-worker"]);
  assert.equal((await preview).main[0].json.last, marker);
  await completed(schedule.id);
  assert.equal(await completed(editor.id), editorId);
  await until(socketResult, "done");
  const output = compose(["exec", "-T", "redis", "redis-cli", "--raw", "hget", "execution:" + single.executionId + ":outputs", "last"]);
  assert.equal(JSON.parse(output).main[0].json.last, marker);
  const singleProgress = await a.call(progress);
  assert.equal(singleProgress.status, "success");
  assert.equal(singleProgress.singleNodeResult.nodeExecutions[0].outputData.main[0].json.last, marker);
  assert.equal(singleProgress.singleNodeResult.executionId, single.executionId);
  await a.call("executions/" + single.executionId + "/cancel", {}, [409]);
  workerTrace(single.executionId);
  console.log("PASS editor and single-node jobs queued despite direct override and delivered both socket completions");
  assert.equal(queued(), 0);
  console.log("PASS scheduled occurrence and standalone preview stayed queued until worker restart");
  const unavailable = await flow("code", { language: "javascript", code: "return items;" });
  const failed = await a.call("executions", { workflowId: unavailable.id, nodeId: "start", mode: "single" });
  let outcome;
  for (let attempt = 0; attempt < 30; attempt++) {
    outcome = await a.call("executions/" + failed.executionId + "/progress");
    if (outcome.singleNodeResult) break;
    await delay(250);
  }
  assert.equal(outcome.status, "error");
  assert.equal(outcome.singleNodeResult.hasFailures, true);
  assert.deepEqual(outcome.singleNodeResult.failedNodes, ["start"]);
  // Drive the internal polling callback with a deterministic Set node. A
  // real queue and worker perform the check. Stub only the downstream launch.
  const source = await flow("set", parameters);
  sql("update workflows set active=true where id=" + literal(source.id));
  const script = [
    'import { db } from "./src/db/client";',
    'import { TriggerService } from "./src/services/TriggerService";',
    'const trigger = new TriggerService(db, {}, {}, {}, {}, {}, {});',
    'let value;',
    'trigger.logTriggerEvent = async () => {};',
    'trigger.updateTriggerEvent = async () => {};',
    'trigger.triggerManager.executeTrigger = async request => {value=request.triggerData.last; return {success:false,reason:"test stop"}};',
    'await trigger.handlePollingTrigger(' + JSON.stringify({ workflowId: source.id, nodeId: "start", id: randomUUID() }) + ');',
    'process.exit(value === ' + JSON.stringify(marker) + ' ? 0 : 1);',
  ].join("\n");
  compose(["exec", "-T", "nodedrop", "bun", "-"], script);
  const logs = compose(["exec", "-T", "nodedrop-worker", "cat", "logs/combined.log"]);
  const poll = logs.trim().split("\n").map(line => JSON.parse(line))
    .find(row => row.workflowId === source.id && row.message === "[ExecutionWorker] Processing job");
  assert.ok(poll?.executionId);
  workerTrace(poll.executionId);
  console.log("PASS polling callback read worker output before dispatch");
  const b = await account();
  await b.call(progress, null, [404]);
  console.log("PASS private preview output, queued progress, cancellation and terminal status");
  sql("insert into workspace_members (workspace_id,user_id,role) values (" +
    literal(b.ws) + "," + literal(a.user) + ",'member')");
  const list = "triggers/active-triggers";
  assert.equal((await a.call(list)).triggers.length, 1);
  assert.equal((await a.call(list, null, [200], b.ws)).triggers.length, 0);
  await a.call(list + "/" + triggerId, null, [404], b.ws, "DELETE");
  const logsPath = "webhooks/" + webhook + "/logs";
  assert.equal((await a.call(logsPath, null, [200], b.ws)).logs.length, 0);
  await a.call("webhook-logs/" + records[0].id, null, [404], b.ws);
  await a.call(logsPath, null, [200], b.ws, "DELETE");
  assert.equal((await a.call(logsPath)).logs.length, 2);
  await a.call(list + "/" + triggerId, null, [200], a.ws, "DELETE");
  await until(schedulers, "0");
  const persisted = await a.call("workflows/" + schedule.id);
  assert.equal(persisted.triggers.find(t => t.nodeId === "start").active, false);
  assert.equal(persisted.nodes.find(n => n.id === "start").disabled, true);
  await a.call("workflows/" + schedule.id, { nodes: persisted.nodes }, [200], a.ws, "PUT");
  assert.equal(sql("select triggers->0->>'active' from workflows where id=" + id), "false");
  assert.equal(sql("select count(*) from trigger_jobs where active and workflow_id=" + id), "0");
  assert.equal(schedulers(), "0");
  console.log("PASS workspace isolation for log detail, deletion, schedule listing and removal after resave");
  const cred = await a.call("credentials", { name: "Synthetic API", type: "httpBasicAuth",
    data: { username: "test", password: providerKey } });
  const request = { inputData: { main: [{ json: {} }] }, credentials: { httpBasicAuth: cred.id },
    parameters: { url: "http://test-provider:8080/verify", method: "GET" } };
  const authorized = await a.call("nodes/http-request/execute", request);
  assert.ok(JSON.stringify(authorized).includes("destination-credential"));
  await a.call("nodes/http-request/execute", request, [400], b.ws);
  console.log("PASS preview cannot use another workspace's saved credential for the same actor");
}
