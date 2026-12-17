import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Use only the disposable Compose database provisioned by production-smoke.mjs.
export async function verifyBackup({ a, b, sql, literal, providerKey, compose }) {
  const marker = randomUUID();
  const credential = { name: "Synthetic API", type: "httpBasicAuth", data: { username: "test", password: marker } };
  const src = await a.call("credentials", credential);
  const target = await b.call("credentials", { ...credential, data: { username: "test", password: providerKey } });
  const graph = {
    name: "Portable", active: false, connections: [], nodes: [
      { id: "start", name: "Start", type: "manual-trigger", parameters: {}, disabled: false, position: { x: 0, y: 0 } },
    ],
  };
  const source = await a.call("workflows", graph);
  sql("insert into workflow_environments (workflow_id) values (" + literal(source.id) + ");" +
      "insert into variables (key,value,scope,user_id,workspace_id,workflow_id) values ('LOCAL_TEST','fixture','LOCAL'," +
      [a.user, a.ws, source.id].map(literal).join(",") + ")");
  const data = await a.call("backup/export", {});
  assert.equal(data.workflows.length, 1);
  assert.equal(data.credentials.length, 1);
  assert.equal(data.variables.length, 1);
  assert.equal(data.environments.length, 1);
  assert.ok(!JSON.stringify(data).includes(marker));
  assert.deepEqual(Object.keys(data.credentials[0]).sort(), ["id", "name", "type"]);
  const node = data.workflows[0].nodes[0];
  node.credentials = [src.id];
  node.parameters = {
    credentialId: src.id, variableId: data.variables[0].id,
    environmentId: data.environments[0].id, workflowId: source.id,
  };
  data.workflows[0].nodes.push({
    id: "request", type: "http-request", name: "Check destination", position: { x: 200, y: 0 },
    parameters: { url: "http://test-provider:8080/verify", method: "GET", authentication: src.id },
  });
  data.workflows[0].connections.push({
    id: "check", sourceNodeId: "start", sourceOutput: "main", targetNodeId: "request", targetInput: "main",
  });
  data.environments[0].nodes = [node];
  const options = { credentialBindings: { [src.id]: target.id } };
  const restore = (data, options, status = 200) => b.call("backup/import", { data, options }, [status]);
  const summary = () => b.call("backup/summary");
  const baseline = await summary();
  await restore({ ...data, version: "unsupported" }, options, 400);
  await restore(data, { credentialBindings: { [src.id]: src.id } }, 400);
  await restore({ ...data, credentials: [{ ...data.credentials[0], type: "wrong" }] }, options, 400);
  const bad = structuredClone(data);
  bad.workflows[0].nodes[0].parameters.variableId = "missing";
  await restore(bad, options, 400);
  const brokenEdge = structuredClone(data);
  brokenEdge.workflows[0].connections = [
    { id: "edge", sourceNodeId: "start", sourceOutput: "main", targetNodeId: "absent", targetInput: "main" },
  ];
  await restore(brokenEdge, options, 400);
  await restore({ ...data, environments: [...data.environments, { ...data.environments[0], id: "second" }] }, options, 400);
  assert.deepEqual(await summary(), baseline);

  // The environment insert runs after workflow and variable creation.
  sql("create function fail_restore() returns trigger language plpgsql as $$ begin raise exception 'test interruption'; end $$;" +
      "create trigger fail_restore before insert on workflow_environments for each row execute function fail_restore()");
  try {
    await restore(data, options, 500);
    assert.deepEqual(await summary(), baseline);
  } finally {
    sql("drop trigger fail_restore on workflow_environments; drop function fail_restore()");
  }

  const result = await restore(data, options);
  assert.equal(result.status, "complete");
  assert.equal(result.linkedCredentials, 1);
  assert.equal(result.credentials.imported, 0);
  assert.equal(result.variables.imported, 1);
  const after = await summary();
  await restore(data, options, 409);
  assert.deepEqual(await summary(), after);
  const copy = await b.call("backup/export", {});
  const [flow] = copy.workflows;
  assert.equal(flow.active, false);
  assert.equal(copy.environments[0].active, false);
  assert.notEqual(flow.id, source.id);
  for (const group of ["variables", "environments"]) {
    assert.notEqual(copy[group][0].id, data[group][0].id);
    assert.equal(copy[group][0].workflowId, flow.id);
  }
  for (const record of [flow, copy.environments[0]]) {
    assert.deepEqual(record.nodes[0].credentials, [target.id]);
    assert.deepEqual(record.nodes[0].parameters, {
      credentialId: target.id, environmentId: copy.environments[0].id,
      variableId: copy.variables[0].id, workflowId: flow.id,
    });
  }
  assert.ok(!JSON.stringify(copy).includes(marker));
  assert.ok((await b.call("credentials/test-saved", { credentialId: target.id })).success);
  const inputMarker = randomUUID();
  const job = await b.call("executions", { workflowId: flow.id, triggerNodeId: "start", triggerData: { text: inputMarker } });
  const requestId = b.lastRequestId();
  assert.match(requestId, /^[0-9a-f-]{36}$/);
  let execution;
  for (let i = 0; i < 80; i++) {
    await new Promise(resolve => setTimeout(resolve, 300));
    execution = await b.call("executions/" + job.executionId);
    if (!["RUNNING", "QUEUED"].includes(execution.status)) break;
  }
  assert.equal(execution.status, "SUCCESS");
  const response = execution.nodeExecutions.find(row => row.nodeId === "request");
  assert.ok(JSON.stringify(response.outputData).includes("destination-credential"));
  const failedWorkflow = structuredClone(flow);
  failedWorkflow.name = "Failure diagnostics";
  failedWorkflow.nodes[1].parameters.url = "http://test-provider:8080/fail";
  const failure = await b.call("workflows", failedWorkflow);
  const rejected = await b.call("executions", { workflowId: failure.id, triggerNodeId: "start", triggerData: { text: inputMarker } });
  const failureId = b.lastRequestId();
  let failed;
  for (let i = 0; i < 80; i++) {
    await new Promise(resolve => setTimeout(resolve, 300));
    failed = await b.call("executions/" + rejected.executionId);
    if (!["RUNNING", "QUEUED"].includes(failed.status)) break;
  }
  assert.equal(failed.status, "ERROR");
  const files = compose(["exec", "-T", "nodedrop", "cat", "logs/combined.log", "logs/error.log"]);
  const logs = files + compose(["logs", "--no-color", "nodedrop", "nodedrop-worker", "test-provider"]);
  for (const token of [inputMarker, "private-provider-failure-marker", "private-provider-success-marker"]) {
    assert.ok(!logs.includes(token), "Workflow marker in operational logs");
  }
  const lines = files.trim().split("\n").map(line => JSON.parse(line));
  for (const [request, executionId] of [[requestId,job.executionId], [failureId,rejected.executionId]]) {
    const related = lines.filter(row => row.requestId === request);
    assert.ok(related.some(row => row.message === "HTTP request" && row.method === "POST" && row.status >= 200 &&
      row.status < 300 && Number.isFinite(row.duration)), "Missing response timing");
    assert.ok(related.some(row => row.workerId && row.executionId === executionId && row.revision), "Missing worker trace");
  }
  console.log("PASS API timing and worker correlation for successful and failed provider requests");
  for (const token of [marker, providerKey, Buffer.from("test:" + providerKey).toString("base64")]) {
    assert.ok(!JSON.stringify(copy).includes(token) && !JSON.stringify(execution).includes(token) && !logs.includes(token),
      "Unexpected secret in portable export, run response or logs");
  }
  console.log("PASS restored workflow authenticated to local test provider using only the destination credential");
  const partial = structuredClone(data);
  partial.workflows[0].id = "independent-source";
  partial.workflows[0].nodes[0].parameters = { credentialId: src.id };
  partial.environments = [];
  partial.variables = [];
  const report = await restore(partial, {});
  assert.equal(report.status, "partial");
  assert.equal(report.credentials.errors.length, 1);
  const unbound = (await b.call("backup/export", {})).workflows.find(row => row.id !== flow.id && row.id !== failure.id);
  assert.deepEqual(unbound.nodes[0].credentials, []);
  assert.ok(!Object.hasOwn(unbound.nodes[0].parameters, "credentialId"));
  assert.ok(!Object.hasOwn(unbound.nodes[1].parameters, "authentication"));
  assert.equal(unbound.active, false);
  const journal = await b.call("workspaces/" + b.ws + "/audit");
  for (const route of ["/import", "/export"]) {
    assert.ok(journal.some(e => e.actor_id === b.user && e.action === "backup.POST " + route), route);
  }
  console.log("PASS portable backup, scoped bindings, reference mapping, interruption rollback, repeat rejection and partial import");
}
