// Run from the repository root with Node 22+ and a locally built image.
// Creates a fresh, randomly named Compose project and removes only that project's volumes.
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const image = process.argv[2] || "nodedrop-candidate:local";
assert.match(image, /^[a-z0-9._:/-]+$/i);
if (process.argv.includes("--cloud")) {
  await import("./cloud-smoke.mjs");
  process.exit(0);
}
const project = "ndtest" + randomBytes(6).toString("hex");
const directory = mkdtempSync(join(tmpdir(), project));
const override = join(directory, "test.yml");
const secret = () => randomBytes(32).toString("hex");
const providerKey = secret();
const browserCheck = process.argv.includes("--browser");
async function availablePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}
const localPort = browserCheck || process.argv.includes("--ui") ? await availablePort() : "";
const origin = "http://localhost:" + (localPort || 5678);
const env = {
  ...process.env, SMTP_HOST: "mailpit", SMTP_PORT: "1025", SMTP_FROM: "noreply@example.com",
  SMTP_USER: "", SMTP_PASSWORD: "", POSTGRES_PASSWORD: secret(), BETTER_AUTH_SECRET: secret(),
  CREDENTIAL_ENCRYPTION_KEY: secret(), JWT_SECRET: secret(),
  EXECUTION_WORKER_CONCURRENCY: "5", PUBLIC_URL: origin, DISABLE_REGISTRATION: "false",
};
const args = ["compose", "--env-file", override + ".env", "-p", project,
  "-f", "docker-compose.yml", "-f", "docker-compose.workers.yml", "-f", override];
function compose(commands, input) {
  return execFileSync("docker", [...args, ...commands], {
    input, encoding: "utf8", env, timeout: 150000, stdio: ["pipe", "pipe", "inherit"],
  }).trim();
}
function assertCleanStop(service) {
  const ids = compose(["ps", "--all", "--quiet", service]).split("\n");
  assert.ok(ids[0], "No container for " + service);
  for (const id of ids) {
    const status = execFileSync("docker", ["inspect", "--format", "{{.State.Status}} {{.State.ExitCode}}", id],
      { encoding: "utf8" }).trim();
    assert.equal(status, "exited 0", service + " did not drain cleanly (" + status + ")");
  }
}
let database = "node_drop";
const sql = input => compose(["exec", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
  "-U", "postgres", "-d", database], input);
const exec = (service, ...cmd) => compose(["exec", "-T", service, ...cmd]);
const literal = value => {
  assert.match(value, /^[A-Za-z0-9_-]+$/);
  return "'" + value + "'";
};
let base;
async function account() {
  let cookie = "", ws = "", requestId;
  const email = randomUUID() + "@example.com", password = secret();
  async function call(path, body, expected = [200, 201, 202], workspace = ws, method = body ? "POST" : "GET", headers = {}) {
    const send = () => fetch(base + "/api/" + path, {
      method, signal: AbortSignal.timeout(15000),
      headers: { ...headers, origin, cookie, "content-type": "application/json",
        ...(workspace ? { "x-workspace-id": workspace } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let response = await send();
    // Several synthetic accounts share the same loopback IP. On fast runners
    // the recovery drill can hit Better Auth's three sign-ins per ten seconds.
    for (let retry = 0; retry < 2 && path === "auth/sign-in/email" && response.status === 429 && !expected.includes(429); retry++) {
      const seconds = Number(response.headers.get("x-retry-after"));
      assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 10,
        "Expected a bounded Better Auth cooldown");
      await response.body?.cancel();
      // The header is rounded to whole seconds. Allow the last fractional second to expire.
      await delay(seconds * 1000 + 1050);
      response = await send();
    }
    requestId = response.headers.get("x-request-id");
    assert.ok(expected.includes(response.status), path + " returned " + response.status);
    if (!response.ok) return;
    if (response.headers.getSetCookie().length) {
      cookie = response.headers.getSetCookie().map(s => s.split(";")[0]).join("; ");
    }
    const result = await response.json();
    return result.data ?? result;
  }
  const created = await call("auth/sign-up/email", { name: "Synthetic fixture", email, password });
  cookie = "";
  await call("auth/sign-in/email", { email, password });
  ws = (await call("workspaces"))[0].id;
  assert.ok(ws && created.user.id);
  return { call, ws, email, password, user: created.user.id, lastRequestId: () => requestId };
}
async function verifyRecovery(account) {
  const { call, email, password } = account;
  const port = compose(["port", "mailpit", "8025"]);
  assert.match(port, /^127\.0\.0\.1:\d+$/);
  async function mailbox(path) {
    const response = await fetch("http://" + port + "/api/v1/" + path, { signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 200);
    return response.json();
  }
  async function requestLink(index) {
    const result = await call("auth/request-password-reset", { email });
    for (let i = 0; i < 30; i++) {
      const { messages } = await mailbox("messages");
      if (messages.length === index) {
        const message = await mailbox("message/" + messages[0].ID);
        assert.equal(message.To[0].Address, email);
        const link = new URL(message.Text.match(/https?:\/\/[^\s]+/)[0]);
        assert.equal(link.origin, origin);
        assert.equal(link.pathname, "/reset-password");
        const token = link.searchParams.get("token");
        assert.ok(token);
        return { result, token };
      }
      await delay(250);
    }
    assert.fail("No recovery email arrived in the isolated mail catcher");
  }
  const unknown = await call("auth/request-password-reset", { email: randomUUID() + "@example.com" });
  const first = await requestLink(1);
  assert.deepEqual(unknown, first.result);
  const newPassword = secret();
  const reset = token => ({ token, newPassword });
  sql("update verifications set expires_at=now()-interval '1 minute' where identifier like 'reset-password:%'");
  await call("auth/reset-password", reset(first.token), [400]);
  const second = await requestLink(2);
  assert.ok(first.token !== second.token);
  await call("auth/reset-password", reset(second.token));
  await call("workspaces", null, [401]);
  await call("auth/reset-password", reset(second.token), [400]);
  await call("auth/sign-in/email", { email, password }, [401]);
  await call("auth/sign-in/email", { email, password: newPassword });
  assert.ok((await call("workspaces")).some(w => w.id === account.ws));
  await call("auth/sign-out", {});
  await call("workspaces", null, [401]);
  await call("auth/sign-in/email", { email, password: newPassword });
  assert.equal((await mailbox("messages")).total, 2);
  const logs = compose(["logs", "--no-color", "nodedrop"]);
  assert.ok(![first.token, second.token, password, newPassword].some(secret => logs.includes(secret)),
    "Sensitive value in API logs");
  console.log("Verified email recovery, expiry, reuse rejection, login and session revocation");
}
async function startHybrid() {
  // Recreate only this test project's API with an embedded worker.
  compose(["stop", "nodedrop-worker"]);
  const hybrid = readFileSync(override, "utf8").replace('"SMTP_REQUIRE_TLS": "false"',
    '"SMTP_REQUIRE_TLS": "false", "WORKER_MODE": "hybrid"');
  writeFileSync(override, hybrid);
  compose(["up", "--wait", "--wait-timeout", "90", "--no-build", "--no-deps", "-d", "nodedrop"]);
  const hybridPort = compose(["port", "nodedrop", "5678"]);
  assert.match(hybridPort, /^127\.0\.0\.1:\d+$/);
  base = "http://" + hybridPort;
  // After recreation a reused loopback port can still have a pooled socket to the old API.
  let healthResponse;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      healthResponse = await fetch(base + "/readyz", { headers: { connection: "close" } });
      if (healthResponse.ok) break;
    } catch (error) {
      if (attempt === 4) throw error;
    }
    await delay(500);
  }
  const hybridHealth = await healthResponse.json();
  assert.equal(hybridHealth.worker.status, "running");
  assert.equal(hybridHealth.worker.concurrency, 5);
}
async function verifyParity(a) {
  const parity = await import("./graph-parity.mjs");
  return parity.verifyParity({ a, sql, literal, startHybrid, compose, providerKey });
}
const pg = (cmd, input) => execFileSync("docker", [...args, "exec", "-T", "postgres", ...cmd],
    { input, env, timeout: 60000, maxBuffer: 256 * 1024 * 1024 });
function setRestoreTarget(redisDb) {
  const config = JSON.parse(readFileSync(override, "utf8").replaceAll("!override ", ""));
  for (const service of ["nodedrop", "nodedrop-worker"]) {
    config.services[service].environment = { ...config.services[service].environment,
      DATABASE_URL: "postgresql://postgres:${POSTGRES_PASSWORD}@postgres:5432/" + database,
      REDIS_URL: "redis://redis:6379/" + redisDb };
  }
  writeFileSync(override, JSON.stringify(config, null, 2).replaceAll('"ports": [', '"ports": !override ['));
}
async function verifyUpgrade(previous) {
  assert.match(previous, /^[a-z0-9._:/-]+$/i);
  const targetConfig = readFileSync(override, "utf8");
  const services = ["nodedrop", "nodedrop-worker"];
  const count = () => Number(sql("select count(*) from drizzle.__drizzle_migrations"));
  const start = () => {
    compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "-d"]);
    const port = compose(["port", "nodedrop", "5678"]);
    assert.match(port, /^127\.0\.0\.1:\d+$/);
    base = "http://" + port;
  };
  writeFileSync(override, targetConfig.replaceAll(JSON.stringify(image), JSON.stringify(previous)));
  start();
  assert.equal(count(), 5);
  const owner = await account();
  const flow = await owner.call("workflows", {
    name: "Upgrade history", active: false, connections: [],
    nodes: [{ id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } }],
  });
  async function completeJob() {
    const job = await owner.call("executions", { workflowId: flow.id, triggerNodeId: "start" });
    for (let i = 0; i < 50; i++) {
      await delay(350);
      const result = await owner.call("executions/" + job.executionId);
      if (result.status === "SUCCESS") {
        assert.equal(result.nodeExecutions.length, 1);
        return job.executionId;
      }
    }
    assert.fail("Upgrade fixture did not complete");
  }
  const id = await completeJob();
  const viewer = await account();
  const marker = secret();
  const credential = await owner.call("credentials", {
    name: "Migration credential", type: "httpBasicAuth", data: { username: "migration", password: marker },
  });
  const pending = randomUUID();
  const month = (new Date().getUTCMonth() + 2) % 12 + 1;
  sql("insert into workspace_members (workspace_id,user_id,role) values (" +
      literal(owner.ws) + "," + literal(viewer.user) + ",'viewer');" +
      "update workflows set active=true where id=" + literal(flow.id) +
      "; insert into trigger_jobs (id,workflow_id,workspace_id,trigger_id,job_key,cron_expression,active,type,timezone)" +
      " values (" + literal(flow.id) + "," + literal(flow.id) + "," + literal(owner.ws) +
      ",'start'," + literal(flow.id) + ",'0 0 1 " + month + " *',true,'schedule','UTC');" +
      "insert into executions (id,workflow_id,workspace_id,status,paused_at) values (" +
      [pending, flow.id, owner.ws].map(literal).join(",") + ",'PAUSED',now());" +
      "insert into scheduled_waits (id,execution_id,workflow_id,node_id,user_id,resume_at,wait_type,execution_state)" +
      " values (" + [pending, pending, flow.id, "start", owner.user].map(literal).join(",") +
      ",now()+interval '10 days','duration','{\"executionPath\":[\"start\"]}')");
  const fingerprint = () => sql([
    "select md5(row(id,workspace_id,user_id,type,data)::text) from credentials where id=" + literal(credential.id),
    "select md5(row(workspace_id,user_id,role)::text) from workspace_members where workspace_id=" + literal(owner.ws) + " order by user_id",
    "select md5(row(id,user_id,workspace_id,nodes,connections,active)::text) from workflows where id=" + literal(flow.id),
    "select md5(row(id,workflow_id,trigger_id,cron_expression,timezone,active)::text) from trigger_jobs where id=" + literal(flow.id),
    "select md5(row(id,execution_id,workflow_id,node_id,user_id,resume_at,status,execution_state)::text) from scheduled_waits where id=" + literal(pending),
    "select md5(row(id,workflow_id,workspace_id,status,started_at)::text) from executions where id in (" + literal(id) + "," + literal(pending) + ") order by id",
  ].join(";"));
  const baseline = fingerprint();
  assert.equal(baseline.split("\n").length, 8);
  async function checkFixture() {
    assert.equal(fingerprint(), baseline);
    const tested = await owner.call("credentials/test-saved", { credentialId: credential.id });
    assert.ok(tested.success && !JSON.stringify(tested).includes(marker));
    assert.ok(!JSON.stringify(await owner.call("credentials/" + credential.id)).includes(marker));
    await viewer.call("workflows", { name: "Viewer denied" }, [403], owner.ws);
    assert.equal(sql("select status from scheduled_waits where id=" + literal(pending)), "pending");
  }
  await checkFixture();
  const { seal, unseal } = await import("../ops/database-backup.mjs");
  const key = secret();
  const snapshot = seal(pg(["pg_dump", "-U", "postgres", "-Fc", database]), key);
  const credentials = { email: owner.email, password: owner.password };
  console.log("Verified saved execution on the five-migration image");
  compose(["stop", ...services]);
  writeFileSync(override, targetConfig);
  start();
  exec("nodedrop", "bun", "run", "db:migrate");
  assert.equal(count(), 11);
  assert.equal(sql("select to_regclass('executions_retry_of_idx')"), "executions_retry_of_idx");
  assert.equal((await owner.call("workflows/" + flow.id)).name, flow.name);
  const record = await owner.call("executions/" + id);
  assert.equal(record.status, "SUCCESS");
  assert.equal(record.nodeExecutions[0].nodeId, "start");
  assert.equal(record.retryOf, null);
  await owner.call("auth/sign-in/email", credentials);
  await checkFixture();
  const afterUpgrade = await completeJob();
  assert.notEqual(afterUpgrade, id);
  console.log("PASS migrations through 0010 and replay preserved login, workspace, workflow, history and new execution");

  // A cloned, interrupted migration already created the column, but contains
  // two synthetic rows claiming the same retry parent. The index must fail.
  const sourceDb = database;
  database = "nd_restore_partial";
  pg(["createdb", "-U", "postgres", database]);
  pg(["pg_restore", "-U", "postgres", "--no-owner", "--no-acl", "--single-transaction", "-d", database],
     unseal(snapshot, key));
  sql("alter table executions add column retry_of text; update executions set retry_of='synthetic-parent'");
  const partial = () => compose(["exec", "-T", "nodedrop", "bun", "-"],
    readFileSync(new URL("./partial-upgrade.mjs", import.meta.url), "utf8"));
  assert.match(partial(), /BLOCKED duplicate parent/);
  assert.equal(count(), 5);
  assert.equal(sql("select to_regclass('executions_retry_of_idx') is null"), "t");
  assert.equal(fingerprint(), baseline);
  assert.equal(sql("select count(*) from executions where retry_of='synthetic-parent'"), "2");
  sql("update executions set retry_of=null where retry_of='synthetic-parent'");
  assert.match(partial(), /UPGRADED/);
  assert.match(partial(), /UPGRADED/);
  assert.equal(count(), 11);
  assert.equal(sql("select to_regclass('executions_retry_of_idx')"), "executions_retry_of_idx");
  assert.equal(fingerprint(), baseline);
  database = sourceDb;
  console.log("PASS partial migration failure, repair and replay preserved permissions, saved credential, wait and schedule");

  // Exercise an offline rotation with one legacy row and one new-format row.
  const secondCredential = await owner.call("credentials", {
    name: "After migration", type: "httpBasicAuth", data: { username: "rotation", password: marker },
  });
  const oldKey = env.CREDENTIAL_ENCRYPTION_KEY;
  const newKey = secret();
  const encoded = () => sql("select md5(data) from credentials order by id");
  assert.equal(sql("select count(*) from credentials where data like 'v2:%'"), "1");
  compose(["stop", ...services]);
  function rotate(mode, replacement, expected = 0) {
    env.NEXT_CREDENTIAL_ENCRYPTION_KEY = replacement;
    let status = 0;
    try {
      compose(["run", "--rm", "-T", "--no-deps", "-e", "NEXT_CREDENTIAL_ENCRYPTION_KEY",
        "nodedrop", "bun", "src/scripts/rotate-credentials.ts", mode]);
    } catch (error) {
      status = error.status;
    } finally {
      delete env.NEXT_CREDENTIAL_ENCRYPTION_KEY;
    }
    assert.equal(status, expected);
  }
  const before = encoded();
  rotate("--check", newKey);
  assert.equal(encoded(), before);
  sql("insert into credentials (id,name,type,user_id,workspace_id,data) select 'zz-invalid','Bad fixture',type,user_id,workspace_id,'invalid' from credentials limit 1");
  const damaged = encoded();
  rotate("--apply", newKey, 1);
  assert.equal(encoded(), damaged);
  sql("delete from credentials where id='zz-invalid'");
  rotate("--apply", newKey);
  assert.notEqual(encoded(), before);
  assert.equal(sql("select count(*) from credentials where data like 'v2:%'"), "2");
  const rotated = encoded();
  rotate("--check", secret(), 1);
  assert.equal(encoded(), rotated);
  env.CREDENTIAL_ENCRYPTION_KEY = newKey;
  start();
  await owner.call("auth/sign-in/email", credentials);
  for (const { id: credentialId } of [credential, secondCredential]) {
    const checked = await owner.call("credentials/test-saved", { credentialId });
    assert.ok(checked.success && !JSON.stringify(checked).includes(marker));
  }
  assert.notEqual(await completeJob(), id);
  const logs = compose(["logs", "--no-color", ...services]);
  assert.ok(![marker, oldKey, newKey].some(value => logs.includes(value)));
  console.log("PASS mixed credential rotation, rollback on corrupt row, old key rejection, restart and validation");

  // Test restoring the matching old image and database together without modifying the upgraded DB.
  const rollbackStart = Date.now();
  compose(["stop", ...services]);
  env.CREDENTIAL_ENCRYPTION_KEY = oldKey;
  database = "nd_restore_rollback";
  pg(["createdb", "-U", "postgres", database]);
  pg(["pg_restore", "-U", "postgres", "--no-owner", "--no-acl", "--single-transaction", "-d", database],
     unseal(snapshot, key));
  writeFileSync(override, targetConfig.replaceAll(JSON.stringify(image), JSON.stringify(previous)));
  setRestoreTarget(11);
  start();
  assert.equal(count(), 5);
  await owner.call("auth/sign-in/email", credentials);
  await checkFixture();
  assert.equal((await owner.call("executions/" + id)).status, "SUCCESS");
  assert.equal(sql("select count(*) from executions where id=" + literal(afterUpgrade)), "0");
  assert.notEqual(await completeJob(), id);
  assert.ok(Date.now() - rollbackStart < 1800000);
  console.log("PASS previous image and matching five-migration backup, fresh login and run, rollback ms", Date.now() - rollbackStart);
}
async function restorePilot(flow, total) {
  const { seal, unseal } = await import("../ops/database-backup.mjs");
  const snapshot = Date.now();
  const backupKey = secret();
  const archive = seal(pg(["pg_dump", "-U", "postgres", "-Fc", "node_drop"]), backupKey);
  const tampered = Buffer.from(archive);
  tampered[18] ^= 1;
  assert.throws(() => unseal(tampered, backupKey));
  assert.throws(() => unseal(archive, secret()));
  const started = Date.now();
  compose(["stop", "nodedrop", "nodedrop-worker"]);
  assertCleanStop("nodedrop");
  assertCleanStop("nodedrop-worker");
  database = "nd_restore_pilot";
  pg(["createdb", "-U", "postgres", database]);
  pg(["pg_restore", "-U", "postgres", "--no-owner", "--no-acl", "--single-transaction", "-d", database],
     unseal(archive, backupKey));
  assert.equal(Number(sql("select count(*) from executions where status='SUCCESS'")), total);
  assert.equal(Number(sql("select count(*) from node_executions")), total * 3);
  assert.equal(sql("select name from workflows where id=" + literal(flow.id)), flow.name);
  setRestoreTarget(10);
  compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "-d"]);
  const port = compose(["port", "nodedrop", "5678"]);
  assert.match(port, /^127\.0\.0\.1:\d+$/);
  base = "http://" + port;
  const recoveryMs = Date.now() - started;
  console.log("Restored pilot to fresh database and Redis DB 10", { total, recoveryMs, snapshotAgeMs: Date.now() - snapshot });
  assert.ok(recoveryMs < 1800000 && Date.now() - snapshot < 86400000);
  return started;
}
async function cancellationFixture(a) {
  return a.call("workflows", {
    name: "Cancellation fixture", active: false, nodes: [
      { id: "start", name: "Start", type: "manual-trigger", parameters: {}, position: { x: 0, y: 0 } },
      { id: "after", name: "After", type: "set", parameters: {}, position: { x: 200, y: 0 } },
    ], connections: [{ id: "straight", sourceNodeId: "start", sourceOutput: "main",
      targetNodeId: "after", targetInput: "main" }],
  });
}

async function checkDirectNodeFailure(a, workflowId) {
  const preview = { workflowId, nodeId: "missing", mode: "single" };
  await a.call("executions", preview, [422]);
  const failure = await a.call("executions", { ...preview, nodeId: "blocked", workflowData: {
    nodes: [{ id: "blocked", name: "Blocked", type: "code", parameters: { language: "javascript", code: "return items;" } }],
    connections: [],
  } });
  assert.ok(failure.executionId && failure.hasFailures);
  assert.equal(failure.status, "failed");
  assert.deepEqual(failure.failedNodes, ["blocked"]);
  console.log("PASS direct node failure retained its run ID and invalid start returned no acceptance");
}

async function checkActiveCancellation(a, chain, queued) {
  if (!queued) await checkDirectNodeFailure(a, chain.id);
  // Keep the first node in flight until the other process has cancelled.
  compose(["exec", "-d", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
    "-U", "postgres", "-d", "node_drop", "-c",
    "BEGIN; SET LOCAL lock_timeout='2s'; LOCK TABLE node_executions IN SHARE MODE; SELECT pg_sleep(6); COMMIT;"]);
  const locks = "select count(*) from pg_locks where relation='node_executions'::regclass and ";
  for (let i = 0; i < 10 && sql(locks + "mode='ShareLock' and granted") !== "1"; i++) await delay(100);
  assert.equal(sql(locks + "mode='ShareLock' and granted"), "1");
  const run = await a.call("executions", { workflowId: chain.id, triggerNodeId: "start", options: { useQueue: false } });
  assert.equal(run.status, queued ? "queued" : "started");
  const route = "executions/" + run.executionId;
  for (let i = 0; i < 10 && sql(locks + "not granted") === "0"; i++) await delay(150);
  assert.ok(Number(sql(locks + "not granted")) >= 1);
  await a.call(route, null, [409], a.ws, "DELETE");
  await a.call(route + "/cancel", {});
  // Wait for the synthetic lock to release and the in-flight node to settle.
  for (let i = 0; i < 50; i++) {
    if (sql(locks + "mode='ShareLock' and granted") === "0") break;
    await delay(200);
  }
  const nodeState = "select status from node_executions where execution_id=" + literal(run.executionId);
  for (let i = 0; i < 15 && sql(nodeState) !== "CANCELLED"; i++) await delay(200);
  console.log("Cancelled node record", queued ? "queued" : "direct", sql(nodeState) || "missing");
  const persisted = await a.call(route);
  assert.equal(persisted.status, "CANCELLED");
  assert.equal(persisted.nodeExecutions.length, 1);
  assert.equal(persisted.nodeExecutions[0].nodeId, "start");
  assert.equal(persisted.nodeExecutions[0].status, "CANCELLED");
  console.log("Verified active cancellation before downstream node", queued ? "dedicated" : "direct");
}

async function run() {
  if (process.argv[3] === "--upgrade-from") return verifyUpgrade(process.argv[4]);
  compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "-d"]);
  const port = compose(["port", "nodedrop", "5678"]);
  assert.match(port, /^127\.0\.0\.1:\d+$/);
  base = "http://" + port;
  const health = await (await fetch(base + "/health")).json();
  assert.equal(health.status, "ok");
  assert.equal(health.worker, null);
  assert.ok(health.nodes.registered_count > 0);
  assert.equal(exec("nodedrop-worker", "id", "-u"), "1001");
  const heartbeat = JSON.parse(exec("nodedrop-worker", "cat", "/tmp/worker-heartbeat"));
  assert.equal(heartbeat.workerId, exec("nodedrop-worker", "hostname"));
  assert.equal(heartbeat.concurrency, 5);
  assert.equal(heartbeat.isRunning, true);
  assert.ok(Date.now() - heartbeat.timestamp < 30000);
  exec("nodedrop-worker", "sh", "-ec", "test -w temp && test -w logs && test -w custom-nodes && ! grep -qi ':162E ' /proc/net/tcp /proc/net/tcp6");
  exec("nodedrop", "bun", "run", "db:migrate");
  assert.ok(Number(sql("select count(*) from drizzle.__drizzle_migrations")) >= 11);
  assert.equal(sql("select to_regclass('automation_jobs')"), "automation_jobs");
  // Package definitions in memory are not global installations in the database.
  const coreCount = health.nodes.core_count ?? health.nodes.registered_count;
  assert.ok(coreCount > 0 && coreCount <= health.nodes.registered_count);
  assert.equal(Number(sql("select count(*) from nodes where workspace_id is null")), coreCount);
  if (process.argv.includes("--schema")) {
    const history = readFileSync(new URL("./branch-upgrade.mjs", import.meta.url), "utf8");
    for (const [variant, database] of [["billing", "nd_cloud_history"], ["retry", "nd_retry_history"], ["automation", "nd_automation_history"]]) {
      exec("postgres", "createdb", "-U", "postgres", database);
      const output = compose(["exec", "-T", "nodedrop", "bun", "-", variant], history);
      assert.ok(output.includes("PASS migration and replay from " + ({billing: "0005_workspace_billing", retry: "0005_execution_retry", automation: "0006_automation"})[variant]));
      console.log(output);
    }
    exec("postgres", "createdb", "-U", "postgres", "nd_schema_drill");
    const script = readFileSync(new URL("./schema-drill.mjs", import.meta.url), "utf8");
    console.log(compose(["exec", "-T", "nodedrop", "bun", "-"], script));
    return;
  }
  const a = await account();
  if (process.argv.includes("--automation")) {
    const { verifyAutomations } = await import("./automation-drill.mjs");
    const {createHash}=await import("node:crypto");
    const runnerKey=secret();
    const runnerConfig=JSON.stringify([{sha256:createHash("sha256").update(runnerKey).digest("hex"),workspace:a.ws,profiles:["fixture"]}]);
    writeFileSync(override,readFileSync(override,"utf8").replace('"SMTP_REQUIRE_TLS": "false"',
      '"NODEDROP_RUNNERS": '+JSON.stringify(runnerConfig)+', "SMTP_REQUIRE_TLS": "false"'));
    return verifyAutomations({ a, account, origin, sql, literal, startHybrid, runnerKey, endpoint:()=>base });
  }
  if (process.argv.includes("--resize")) {
    const { resizeUnderLoad } = await import("./staging-drills.mjs");
    return resizeUnderLoad({ a, sql, literal, compose, env });
  }
  if (process.argv.includes("--wall-clock")) {
    const { verifyCalendar } = await import("./staging-drills.mjs");
    return verifyCalendar({ a, sql, literal, compose });
  }
  if (process.argv.includes("--triggers")) {
    const { verifyTriggers } = await import("./trigger-drill.mjs");
    return verifyTriggers({ a, sql, literal, compose, base, providerKey, account });
  }
  if (process.argv.includes("--wait")) {
    const { verifyTimers } = await import("./timer-drill.mjs");
    return verifyTimers({ a, sql, literal, compose, startHybrid, reconnect: () => {
      const current = compose(["port", "nodedrop", "5678"]);
      assert.match(current, /^127\.0\.0\.1:\d+$/);
      base = "http://" + current;
    } });
  }
  const cancelProvider = process.argv.includes("--provider-cancel");
  if (process.argv.includes("--interrupt") || cancelProvider) {
    const credential = await a.call("credentials", { name: "Synthetic API", type: "httpBasicAuth",
      data: { username: "test", password: providerKey } });
    const writes = () => compose(["logs", "--no-color", "test-provider"]).match(/write-accepted/g)?.length || 0;
    const modes = cancelProvider ? ["dedicated", "direct"] : ["drain", "crash", "direct"];
    for (const [index, mode] of modes.entries()) {
      const count = index + 1;
      if (mode === "direct") await startHybrid();
      const flow = await a.call("workflows", {
        name: "Worker " + mode, active: false, nodes: [
          { id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } },
          { id: "write", type: "http-request", name: "Write", position: { x: 200, y: 0 },
            parameters: { url: "http://test-provider:8080/" + mode, method: "POST", authentication: credential.id } },
          { id: "after", type: "set", name: "After", parameters: { values: [{ keyValue: { key: "after", value: "done" } }] }, position: { x: 400, y: 0 } },
        ], connections: [["start", "write"], ["write", "after"]].map(([sourceNodeId, targetNodeId]) => ({
          id: targetNodeId, sourceNodeId, targetNodeId, sourceOutput: "main", targetInput: "main",
        })),
      });
      const { executionId } = await a.call("executions", { workflowId: flow.id, triggerNodeId: "start",
        options: { useQueue: mode !== "direct" } });
      const id = literal(executionId);
      for (let i = 0; i < 30 && writes() < count; i++) await delay(250);
      assert.equal(writes(), count);
      const status = () => sql("select status from executions where id=" + id);
      assert.equal(status(), "RUNNING");
      if (cancelProvider) {
        const path = "executions/" + executionId;
        await a.call(path + "/cancel", {});
        assert.equal(status(), "CANCELLED");
        // The provider accepted the write and replies after six seconds.
        // Cancellation must still win when the late success arrives.
        await delay(6800);
        const result = await a.call(path);
        assert.equal(result.status, "CANCELLED");
        assert.deepEqual(result.nodeExecutions.map(row => row.nodeId + "=" + row.status).sort(),
          ["start=SUCCESS", "write=CANCELLED"]);
        assert.equal(writes(), count);
        console.log("PASS", mode, "late provider reply left run cancelled with no downstream step or second write");
        continue;
      }
      const started = Date.now();
      if (mode === "direct") {
        const stopped = promisify(execFile)("docker", [...args, "stop", "nodedrop"], { env, timeout: 60000 });
        try {
          let draining = false;
          for (let i = 0; i < 20 && !draining; i++) {
            await delay(150);
            const response = await fetch(base + "/readyz");
            draining = response.status === 503 && (await response.json()).status === "draining";
          }
          assert.ok(draining);
          const refused = await fetch(base + "/api/executions", { method: "POST" });
          assert.equal(refused.status, 503);
        } finally {
          await stopped;
          assertCleanStop("nodedrop");
        }
      } else {
        compose([mode === "drain" ? "stop" : "kill", "nodedrop-worker"]);
        if (mode === "drain") assertCleanStop("nodedrop-worker");
      }
      console.log("At stop", mode, sql("select node_id, status from node_executions where execution_id=" + id));
      if (mode !== "crash") assert.equal(status(), "SUCCESS");
      if (mode !== "direct") compose(["start", "nodedrop-worker"]);
      while (status() === "RUNNING" && Date.now() - started < 135000) await delay(1000);
      const nodes = sql("select node_id || '=' || status from node_executions where execution_id=" + id + " order by node_id");
      if (mode === "crash") {
        assert.equal(status(), "ERROR");
        assert.equal(sql("select error->>'code' from executions where id=" + id), "OUTCOME_UNKNOWN");
        assert.equal(nodes, "start=SUCCESS\nwrite=ERROR");
        await a.call("executions/" + executionId + "/retry", {}, [409]);
        await a.call("executions/queue/failed/" + executionId + "/retry", {}, [409]);
        assert.equal(sql("select count(*) from executions where retry_of=" + id), "0");
      } else {
        assert.equal(nodes, "after=SUCCESS\nstart=SUCCESS\nwrite=SUCCESS");
      }
      assert.equal(writes(), count);
      console.log("PASS worker", mode, "elapsed ms", Date.now() - started, "total provider writes", count);
    }
    return;
  }
  if (process.argv.includes("--cancel")) {
    const chain = await cancellationFixture(a);
    await checkActiveCancellation(a, chain, true);
    await startHybrid();
    await checkActiveCancellation(a, chain, false);
    return;
  }
  if (checkRedis) {
    const cli = (db, ...args) => exec("redis", "redis-cli", "--raw", "-p", "6382", "-n", String(db), ...args);
    const flow = await a.call("workflows", {
      name: "Redis isolation", active: false, connections: [],
      nodes: [{ id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } }],
    });
    const job = await a.call("executions", { workflowId: flow.id, triggerNodeId: "start" });
    assert.equal(job.status, "queued");
    for (let i = 0; i < 50; i++) {
      if ((await a.call("executions/" + job.executionId)).status === "SUCCESS") break;
      await delay(300);
    }
    const result = await a.call("executions/" + job.executionId);
    assert.equal(result.status, "SUCCESS");
    assert.equal(result.nodeExecutions.length, 1);
    for (const queue of ["workflow-executions", "schedule-jobs", "wait-jobs"]) {
      assert.equal(cli(8, "exists", "bull:" + queue + ":meta"), "1", queue);
    }
    assert.equal(cli(0, "dbsize"), "0");
    const channels = cli(8, "pubsub", "channels").split("\n");
    assert.ok(channels.includes("db8:execution-events"));
    assert.ok(channels.some(key => key.startsWith("db8:socket.io")));
    assert.ok(!channels.some(key => /^(execution-events|socket\.io)/.test(key)));
    const logs = compose(["logs", "--no-color", "nodedrop", "nodedrop-worker"]);
    assert.ok(!logs.includes(redisPassword) && !logs.includes(encodeURIComponent(redisPassword)));
    // Two independent yearly schedules should coexist. Use a future month so
    // this fixture cannot dispatch while it runs, even around midnight.
    const month = (new Date().getUTCMonth() + 2) % 12 + 1;
    const second = await a.call("workflows", {
      name: "Other schedule", active: false, connections: [], nodes: flow.nodes,
    });
    for (const id of [flow.id, second.id]) {
      sql("update workflows set active=true where id=" + literal(id) +
        "; insert into trigger_jobs (id,workflow_id,workspace_id,trigger_id,job_key,cron_expression,active,type,timezone)" +
        " values (" + literal(id) + "," + literal(id) + "," + literal(a.ws) +
        ",'start'," + literal(id) + ",'0 0 1 " + month + " *',true,'schedule','UTC')");
    }
    const schedules = () => cli(8, "zrange", "bull:schedule-jobs:repeat", "0", "-1").split("\n").filter(Boolean).sort();
    const key = id => "nd." + Buffer.from(id).toString("base64url") + "." + id;
    const sync = (method, id) => compose(["exec", "-T", "nodedrop", "bun", "-"],
      'import { ScheduleJobManager } from "./src/scheduled-jobs/ScheduleJobManager";' +
      'import { db } from "./src/db/client"; const manager = new ScheduleJobManager(db, {});' +
      'try { await manager.' + method + '(' + (id ? JSON.stringify(id) : '') +
      '); } finally { await manager.shutdown(); } process.exit(0);');
    sync("initialize");
    assert.deepEqual(schedules(), [key(flow.id), key(second.id)].sort());
    sync("syncWorkflowJobs", flow.id);
    assert.deepEqual(schedules(), [key(flow.id), key(second.id)].sort());
    sql("update trigger_jobs set active=false where workflow_id=" + literal(flow.id));
    sync("syncWorkflowJobs", flow.id);
    assert.deepEqual(schedules(), [key(second.id)]);
    cli(8, "set", "bull:schedule-jobs:sentinel", "preserved");
    compose(["stop","nodedrop-worker"]);
    const pending = await a.call("executions",{workflowId: flow.id,triggerNodeId:"start"});
    assert.equal(pending.status,"queued");
    cli(8, "save");
    compose(["restart", "redis"]);
    compose(["restart", "nodedrop"]);
    compose(["up", "--wait", "--wait-timeout", "110", "--no-build", "-d"]);
    assert.equal(cli(8, "get", "bull:schedule-jobs:sentinel"), "preserved");
    assert.deepEqual(schedules(), [key(second.id)]);
    for (let i=0;i<60 && sql("select status from executions where id="+literal(pending.executionId))!=="SUCCESS";i++) await delay(250);
    assert.equal(sql("select count(*) from node_executions where execution_id="+literal(pending.executionId)+" AND status='SUCCESS'"),"1");
    console.log("PASS queued job survived Redis and API restart exactly once");
    console.log("PASS independent schedule updates, deactivation and API restart");
    console.log("PASS authenticated Redis, DB 8 queues, execution, event and socket channels, empty DB 0");
    return;
  }
  if (process.argv.includes("--alerts")) {
    const { alertDrill } = await import("./alert-drill.mjs");
    const stateFile = join(directory, "alerts.json");
    try {
      return await alertDrill({ account: a, compose, base, stateFile });
    } finally {
      if (existsSync(stateFile)) unlinkSync(stateFile);
    }
  }
  if (process.argv.includes("--capacity") || process.argv.includes("--mixed")) {
    const { capacity } = await import("./capacity.mjs");
    sql("UPDATE users SET role='admin' WHERE id="+literal(a.user));
    await a.call("auth/sign-in/email",{email:a.email,password:a.password});
    return capacity({ account: a, sql, compose, providerKey, startHybrid, base, literal });
  }
  if (process.argv.includes("--pilot")) {
    const { pilot } = await import("./pilot.mjs");
    return pilot({ account: a, sql, compose, restore: restorePilot, startHybrid, providerKey });
  }
  if (process.argv.includes("--parity")) return verifyParity(a);
  if (browserCheck) {
    const { verifyBrowser } = await import("./browser/check.mjs");
    const flow = await a.call("workflows", {
      name: "Worker recovery fixture", active: false, connections: [],
      nodes: [{ id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } }],
    });
    compose(["stop", "nodedrop-worker"]);
    const job = await a.call("executions", { workflowId: flow.id, triggerNodeId: "start" });
    await verifyBrowser({ origin, account: a, flow, job, startWorker: () => compose(["start", "nodedrop-worker"]),
      checkPersisted: id => {
        assert.equal(sql("select status from executions where id=" + literal(id)), "SUCCESS");
        assert.equal(sql("select count(*) from node_executions where execution_id=" + literal(id) +
          " and status='SUCCESS'"), "1");
      },
      checkDeletion: async id => {
        const path = "executions/" + id;
        // The trigger exists only in this test's disposable database.
        sql("CREATE FUNCTION fail_delete() RETURNS trigger LANGUAGE plpgsql AS $body$ " +
          "BEGIN RAISE EXCEPTION 'synthetic deletion failure'; END; $body$; " +
          "CREATE TRIGGER fail_delete BEFORE DELETE ON executions FOR EACH ROW EXECUTE FUNCTION fail_delete();");
        try {
          await a.call(path, null, [500], a.ws, "DELETE");
          assert.equal((await a.call(path)).status, "CANCELLED");
        } finally {
          sql("DROP TRIGGER fail_delete ON executions; DROP FUNCTION fail_delete();");
        }
        assert.equal((await a.call(path, null, [200], a.ws, "DELETE")).id, id);
        await a.call(path, null, [404], a.ws, "DELETE");
        assert.equal(sql("select count(*) from executions where id=" + literal(id)), "0");
      },
    });
    console.log("Browser recovery worker", exec("nodedrop-worker", "hostname"));
    return;
  }
  if (process.argv.includes("--retention")) {
    const { retention } = await import("./retention.mjs");
    return retention({ a, sql, exec });
  }
  const b = await account();
  if (process.argv.includes("--operations")) {
    const { operations } = await import("./operations-drill.mjs");
    return operations({ a, b, sql, literal, providerKey, compose });
  }
  if (process.argv.includes("--backup")) {
    const { verifyBackup } = await import("./backup-drill.mjs");
    return verifyBackup({ a, b, sql, literal, providerKey, compose });
  }
  if (process.argv.includes("--marketplace")) {
    const { verifyMarketplace } = await import("./marketplace-smoke.mjs");
    return verifyMarketplace(a, b, origin);
  }
  if (process.argv.includes("--catalog")) {
    const script = readFileSync(new URL("./catalog-drill.mjs", import.meta.url), "utf8");
    function catalog(phase) {
      const fixture = JSON.stringify({ a: a.ws, b: b.ws, phase });
      const output = compose(["exec", "-T", "nodedrop", "bun", "-"], "const fixture = " + fixture + ";\n" + script);
      assert.ok(output.includes("PASS catalog " + phase));
    }
    catalog("install");
    assert.equal(sql("select install_count from node_packages where name='official:delay'"), "1");
    const flow = await a.call("workflows", {
      name: "Package test", active: false, nodes: [
        { id: "start", type: "manual-trigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } },
        { id: "wait100", type: "delay", name: "Delay", parameters: { timeUnit: "milliseconds", amount: 100 },
          position: { x: 220, y: 0 } },
      ], connections: [
        { id: "edge", sourceNodeId: "start", targetNodeId: "wait100", sourceOutput: "main", targetInput: "main" },
      ],
    });
    const job = await a.call("executions", { workflowId: flow.id, triggerNodeId: "start" });
    assert.equal(job.status, "queued");
    let result;
    for (let i = 0; i < 50; i++) {
      await delay(250);
      result = await a.call("executions/" + job.executionId);
      if (!["QUEUED", "RUNNING"].includes(result.status)) break;
    }
    assert.equal(result.status, "SUCCESS");
    assert.deepEqual(result.nodeExecutions.map(n => n.nodeId).sort(), ["start", "wait100"]);
    assert.ok(result.nodeExecutions.every(n => n.status === "SUCCESS"));
    catalog("remove");
    assert.equal(sql("select count(*) from nodes where name='delay' and workspace_id is not null"), "0");
    assert.equal(sql("select install_count from node_packages where name='official:delay'"), "0");
    console.log("PASS workspace package isolation, version rejection, dedicated execution and independent uninstall");
    return;
  }
  if (process.argv.includes("--isolation")) {
    console.log(compose(["exec", "-T", "nodedrop", "bun", "-"],
      readFileSync(new URL("./runner-ipc.mjs", import.meta.url), "utf8")));
    const { verifyIsolation } = await import("./isolation.mjs");
    return verifyIsolation({ a, b, sql, literal, compose });
  }
  await verifyRecovery(b);
  if (process.argv.includes("--auth-only")) return;
  sql(readFileSync(new URL("./node-uniqueness.sql", import.meta.url), "utf8"));
  const body = { name: "Local smoke", nodes: [{ id: "start", name: "Start", type: "manual-trigger",
    parameters: {}, position: { x: 0, y: 0 } }], connections: [], active: false };
  const flow = await a.call("workflows", body);
  const fixture = JSON.stringify({ flow: flow.id, user: a.user, ws: a.ws });
  const drill = readFileSync(new URL("./enqueue-drill.mjs", import.meta.url), "utf8");
  const report = compose(["exec", "-T", "nodedrop", "bun", "-"], "const fixture = " + fixture + ";\n" + drill);
  assert.ok(report.includes("PASS rejected enqueue"));
  assert.equal(sql("select count(*) from executions"), "0");
  console.log("PASS rejected enqueue removed SQL and Redis state and left no job");
  if (process.argv.includes("--enqueue")) return;
  const remote = await b.call("workflows", body);
  await b.call("backup/summary", null, [403], a.ws);
  await b.call("executions", { workflowId: flow.id }, [403, 404, 422]);
  sql(`INSERT INTO workspace_members (workspace_id,user_id,role) VALUES (${literal(a.ws)},${literal(b.user)},'viewer');`);
  await b.call("workflows", body, [403], a.ws);
  await b.call("executions", { workflowId: flow.id }, [403], a.ws);
  await b.call("backup/export", {}, [403], a.ws);
  sql(`UPDATE workspace_members SET role='member' WHERE workspace_id=${literal(a.ws)} AND user_id=${literal(b.user)};`);
  const memberFlow = await b.call("workflows", body, [201], a.ws);
  assert.equal(memberFlow.workspaceId, a.ws);
  await b.call("backup/export", {}, [403], a.ws);
  const start = { workflowId: flow.id, triggerNodeId: "start", options: { useQueue: false } };
  await a.call("executions", { ...start, triggerNodeId: "missing" }, [422]);
  assert.equal(sql("select count(*) from executions"), "0");
  compose(["stop", "nodedrop-worker"]);
  const job = await a.call("executions", start);
  assert.equal(job.status, "queued");
  const path = "executions/" + job.executionId;
  await delay(500);
  assert.equal((await a.call(path)).status, "QUEUED");
  await b.call(path, null, [403, 404]);
  await b.call(path + "/cancel", {}, [403, 404]);
  await b.call(path, null, [403, 404], b.ws, "DELETE");
  await a.call(path, null, [409], a.ws, "DELETE");
  const cancelled = await a.call("executions", { ...start, triggerData: { marker: "original-input" } });
  await a.call("executions/" + cancelled.executionId + "/cancel", {});
  compose(["start", "nodedrop-worker"]);
  let result;
  for (let i = 0; i < 50; i++) {
    await delay(400);
    result = await a.call(path);
    if (result.status === "SUCCESS") break;
  }
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.nodeExecutions.length, 1);
  assert.equal(sql("select status from executions where id=" + literal(cancelled.executionId)), "CANCELLED");
  assert.equal(sql("select count(*) from node_executions where execution_id=" + literal(cancelled.executionId)), "0");
  console.log("Recovered job", job.executionId, "worker", exec("nodedrop-worker", "hostname"));
  const history = await a.call("execution-history");
  assert.equal(history.total, 2);
  assert.ok(history.executions.some(row => row.id === job.executionId));
  assert.equal((await a.call("execution-history/analytics")).analytics.totalExecutions, 2);
  assert.equal((await b.call("execution-history")).total, 0);
  assert.equal((await b.call("execution-history", null, [200], a.ws)).total, 0);
  assert.equal((await b.call("execution-history/analytics")).analytics.totalExecutions, 0);
  assert.equal((await b.call("execution-history/search/errors?pattern=test")).count, 0);
  for (const kind of ["logs", "debug", "export"]) {
    const target = "execution-history/" + job.executionId + "/" + kind;
    await a.call(target, null, kind === "logs" ? [200] : [404]);
    await b.call(target, null, [404]);
    await b.call(target, null, [404], a.ws);
  }
  await a.call("node-types/DEBUG/registry", null, [404]);
  await a.call("debug/oauth-sessions", null, [404]);
  console.log("History and analytics isolated, production diagnostics unavailable");
  // A retry must survive a changed draft and must have at most one child.
  const retryPath = "executions/" + cancelled.executionId + "/retry";
  await b.call(retryPath, {}, [404]);
  await a.call(path + "/retry", {}, [400]);
  sql("update workflows set nodes='[]' where id=" + literal(flow.id));
  const retries = await Promise.all([a.call(retryPath, {}, [201,409]), a.call(retryPath, {}, [201,409])]);
  assert.equal(retries.filter(Boolean).length, 1);
  const retry = retries.find(Boolean);
  assert.equal(retry.retryOf, cancelled.executionId);
  assert.equal(retry.status, "queued");
  assert.notEqual(retry.executionId, cancelled.executionId);
  await a.call(retryPath, {}, [409]);
  for (let i = 0; i < 50; i++) {
    await delay(300);
    result = await a.call("executions/" + retry.executionId);
    if (result.status === "SUCCESS") break;
  }
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.retryOf, cancelled.executionId);
  assert.equal(result.nodeExecutions[0].nodeId, "start");
  assert.equal(result.triggerData.marker, "original-input");
  assert.equal(sql("select count(*) from executions where retry_of=" + literal(cancelled.executionId)), "1");
  sql("update workflows set nodes=(select workflow_snapshot->'nodes' from executions where id=" +
    literal(cancelled.executionId) + ") where id=" + literal(flow.id));
  console.log("Verified concurrent retry deduplication, snapshot, workspace and trigger data");
  await a.call(path + "/cancel", {}, [400, 409]);
  assert.equal((await a.call(path)).status, "SUCCESS");
  await a.call(path, null, [200], a.ws, "DELETE");
  await a.call(path, null, [404]);
  sql(`INSERT INTO workflows (name,user_id,workspace_id) SELECT 'Fixture '||i,${literal(a.user)},${literal(a.ws)}
       FROM generate_series(1,1000) i;
       INSERT INTO workflow_environments (workflow_id) VALUES (${literal(flow.id)}),(${literal(remote.id)});`);
  const marker = secret();
  sql(`INSERT INTO credentials (name, type, user_id, workspace_id, data)
       VALUES ('Metadata only', 'test', ${literal(a.user)}, ${literal(a.ws)}, ${literal(marker)});`);
  const summary = await a.call("backup/summary");
  const data = await a.call("backup/export", {});
  console.log("Scoped export", data.workflows.length, "workflows", data.environments.length, "environments");
  assert.equal(data.credentials.length, 1);
  assert.ok(!JSON.stringify(data).includes(marker));
  assert.equal(data.workflows.length, 1001);
  assert.equal(summary.workflows, data.workflows.length);
  assert.equal(new Set(data.workflows.map(row => row.id)).size, 1001);
  assert.ok(data.workflows.every(row => row.workspaceId === a.ws));
  assert.deepEqual(data.environments.map(e => e.workflowId), [flow.id]);
  data.workflows = data.workflows.filter(row => row.id === flow.id);
  await b.call("backup/import", { data: { ...data, version: "unsupported" } }, [400]);
  const bad = { ...data, environments: [{ ...data.environments[0], workflowId: remote.id }] };
  await b.call("backup/import", { data: bad }, [400]);
  assert.equal((await b.call("backup/summary")).workflows, 1);
  const imported = await b.call("backup/import", { data });
  assert.equal(imported.workflows.imported, 1);
  assert.equal(imported.credentials.imported, 0);
  assert.equal(imported.credentials.errors.length, 1);
  const after = await b.call("backup/export", {});
  const copy = after.workflows.find(row => row.id !== remote.id);
  assert.ok(copy && copy.id !== flow.id && copy.active === false && copy.workspaceId === b.ws);
  assert.ok(after.environments.some(row => row.workflowId === copy.id && !row.active));
  async function awaitReadiness(expected) {
    for (let i = 0; i < 50; i++) {
      const probe = await fetch(base + "/readyz", { signal: AbortSignal.timeout(7000) });
      if (probe.status === expected) return;
      await delay(500);
    }
    assert.fail("Readiness did not reach HTTP " + expected);
  }
  for (const service of ["redis", "postgres"]) {
    compose(["stop", service]);
    try {
      await awaitReadiness(503);
      assert.equal((await fetch(base + "/livez", { signal: AbortSignal.timeout(3000) })).status, 200);
      if (service === "redis") {
        const before = sql("select count(*) from executions");
        await a.call("executions", start, [503]);
        assert.equal(sql("select count(*) from executions"), before);
        await delay(10500);
        exec("nodedrop-worker", "test", "!", "-e", "/tmp/worker-heartbeat");
      }
    } finally {
      compose(["start", service]);
    }
    await awaitReadiness(200);
    const accepted = await a.call("executions", start);
    assert.equal(accepted.status, "queued");
    for (let i = 0; i < 50; i++) {
      await delay(400);
      result = await a.call("executions/" + accepted.executionId);
      if (result.status === "SUCCESS") break;
    }
    assert.equal(result.status, "SUCCESS");
    assert.equal(result.nodeExecutions.length, 1);
    console.log("Recovered after stopping", service);
  }
  const chain = await cancellationFixture(a);
  await checkActiveCancellation(a, chain, true);
  // Hold result inserts briefly inside the disposable database. This creates
  // a repeatable backlog and measures concurrency without external calls.
  for (const replicas of [1, 3, 1]) {
    // Keep saturation tests within the ten-run pilot ceiling, including the
    // extra job that must stay queued. The throughput pilot always uses five.
    const perWorker = Math.min(5, Math.floor(9 / replicas));
    env.EXECUTION_WORKER_CONCURRENCY = String(perWorker);
    compose(["up", "--wait", "--wait-timeout", "90", "--no-build", "--no-deps",
      "--scale", "nodedrop-worker=" + replicas, "-d", "nodedrop-worker"]);
    assert.equal(compose(["ps", "-q", "nodedrop-worker"]).split("\n").length, replicas);
    compose(["exec", "-d", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
      "-U", "postgres", "-d", "node_drop", "-c",
      "BEGIN; SET LOCAL lock_timeout='2s'; LOCK TABLE node_executions IN SHARE MODE; SELECT pg_sleep(9); COMMIT;"]);
    const lockCount = "select count(*) from pg_locks where relation='node_executions'::regclass and mode='ShareLock' and granted";
    for (let i = 0; i < 10 && sql(lockCount) !== "1"; i++) await delay(100);
    assert.equal(sql(lockCount), "1");
    const count = replicas * perWorker + 1;
    const batch = await Promise.all(Array.from({ length: count }, () => a.call("executions", start)));
    assert.ok(batch.every(item => item.status === "queued"));
    assert.equal(new Set(batch.map(item => item.executionId)).size, count);
    const ids = batch.map(item => literal(item.executionId)).join(",");
    const workers = "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where l.relation='node_executions'::regclass and not l.granted and l.mode='RowExclusiveLock' group by a.client_addr order by count(*)";
    const expected = Array(replicas).fill(String(perWorker)).join("\n");
    for (let i = 0; i < 10 && sql(workers) !== expected; i++) await delay(150);
    assert.equal(sql(workers), expected);
    assert.equal(sql("select count(*) from executions where status='QUEUED' and id in (" + ids + ")"), "1");
    console.log("Concurrency verified", replicas, "worker(s),", perWorker, "active each, 1 queued");
    const completed = "select count(*) from executions where status='SUCCESS' and id in (" + ids + ")";
    for (let i = 0; i < 35 && Number(sql(completed)) !== count; i++) await delay(400);
    assert.equal(Number(sql(completed)), count);
    assert.equal(Number(sql("select count(*) from node_executions where execution_id in (" + ids + ")")), count);
    assert.equal(Number(sql("select count(distinct execution_id) from node_executions where execution_id in (" + ids + ") and status='SUCCESS'")), count);
  }
  await startHybrid();
  await checkActiveCancellation(a, chain, false);
  for (const useQueue of [false, true]) {
    const next = await a.call("executions", { ...start, options: { useQueue } });
    assert.equal(next.status, useQueue ? "queued" : "started");
    for (let i = 0; i < 50; i++) {
      await delay(400);
      result = await a.call("executions/" + next.executionId);
      if (result.status === "SUCCESS") break;
    }
    assert.equal(result.status, "SUCCESS");
    assert.equal(result.nodeExecutions.length, 1);
    console.log("Hybrid completed", useQueue ? "queued" : "direct", "execution");
  }
  console.log("PASS fresh install, replay, login, node constraints, queue recovery, cancellation, isolation and backup round trip");
}

const checkRedis = process.argv.includes("--redis");
const redisPassword = secret() + "%41:@/";
const redisEnv = process.argv.length <= 3 || process.argv.includes("--capacity") ? {
  // Exercise physical pool saturation separately from the fairness drill.
  EXECUTION_WORKSPACE_CONCURRENCY: "10", METRICS_INTERVAL_MS: "250",
} : process.argv.includes("--operations") ? {
  EXECUTION_WORKSPACE_CONCURRENCY: "2", NODE_TIMEOUT_MS: "3200", WORKFLOW_TIMEOUT_MS: "4500",
  OPERATIONS_INTERVAL_MS: "2000", CLEANUP_BATCH: "2", EXECUTION_RETENTION_DAYS: "30",
} : process.argv.includes("--retention") ? {
  OPERATIONS_INTERVAL_MS: "600", CLEANUP_BATCH: "4", EXECUTION_RETENTION_DAYS: "30",
  EXECUTION_COMPLETION_TTL: "2", QUEUE_KEEP_COMPLETED: "12", LOG_FILE_BYTES: "131072", LOG_FILE_COUNT: "2",
} : checkRedis ? {
  REDIS_URL: "redis://default:" + encodeURIComponent(redisPassword) + "@redis:6382/8",
  ENABLE_SOCKET_REDIS_ADAPTER: "true",
} : {};
writeFileSync(override + ".env", "");
writeFileSync(override, JSON.stringify({ services: {
  ...(["--backup", "--interrupt", "--provider-cancel", "--parity", "--triggers", "--operations", "--capacity", "--mixed", "--pilot"].some(flag => process.argv.includes(flag)) ? {
    "test-provider": {
      image: "oven/bun:1.3.14-slim",
      environment: { FIXTURE_KEY: providerKey },
      command: ["bun", "-e", [
        'const expected = "Basic " + Buffer.from("test:" + process.env.FIXTURE_KEY).toString("base64");',
        'const seen = new Set(); Bun.serve({ port: 8080, async fetch(request) {',
        'if (request.headers.get("authorization") !== expected) return new Response(null, {status:401});',
        'const path = new URL(request.url).pathname;',
        'if(path === "/slow") await Bun.sleep(1800); if (path.startsWith("/latency/")) { await Bun.sleep(100); return Response.json({step:path.split("/").pop()}); }',
        'if (path.startsWith("/once-") && !seen.has(path)) { seen.add(path); return new Response(null, {status:400}); }',
        'if (path === "/effect" && request.method === "POST") { console.log("effect-accepted"); return Response.json({ok:true}); }',
        'if (request.method === "POST") { console.log("write-accepted"); await Bun.sleep(6000); }',
        'if (new URL(request.url).pathname === "/fail") return Response.json({error:"private-provider-failure-marker"}, {status:400});',
        'return Response.json({verified:"destination-credential", value:"private-provider-success-marker"}); } });',
      ].join(" ")],
    },
  } : {}),
  mailpit: { image: "axllent/mailpit:v1.22.3", ports: ["127.0.0.1::8025", "127.0.0.1::1025"] },
  postgres: { container_name: project + "-pg", healthcheck: { interval: "3s", retries: 15 } },
  redis: { container_name: project + "-redis", healthcheck: { interval: "3s" },
    ...(checkRedis ? {
      command: ["redis-server", "--port", "6382", "--requirepass", redisPassword],
      environment: { REDISCLI_AUTH: redisPassword },
      healthcheck: { interval: "3s", test: ["CMD", "redis-cli", "-p", "6382", "ping"] },
    } : {}),
  },
  nodedrop: { image, environment: { ...redisEnv, ...(process.argv.includes("--isolation") ? { ENABLE_SOCKET_REDIS_ADAPTER: "true" } : {}), SMTP_REQUIRE_TLS: "false", GENERATE_NODE_EMBEDDINGS: "false" }, container_name: project + "-api", ports: ["127.0.0.1:" + localPort + ":5678"], healthcheck: { interval: "5s" } },
  "nodedrop-worker": { image, environment: redisEnv, healthcheck: { interval: "5s" } },
} }, null, 2).replaceAll('"ports": [', '"ports": !override ['));
try {
  await run();
} finally {
  compose(["down", "--volumes", "--timeout", "10"]);
  unlinkSync(override);
  unlinkSync(override + ".env");
  rmdirSync(directory);
}
