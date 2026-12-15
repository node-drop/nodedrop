// Run from the repository root with Node 22+ and a locally built image.
// Creates a fresh, randomly named Compose project and removes only that project's volumes.
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const image = process.argv[2] || "nodedrop-candidate:local";
assert.match(image, /^[a-z0-9._:/-]+$/i);
const project = "ndtest" + randomBytes(6).toString("hex");
const directory = mkdtempSync(join(tmpdir(), project));
const override = join(directory, "test.yml");
const secret = () => randomBytes(32).toString("hex");
async function availablePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}
const localPort = await availablePort();
const cloud = process.argv.includes("--cloud");
const origin = cloud ? "https://cloud.nodedrop.test" : "http://localhost:" + (localPort || 5678);
const password = secret();
const environment = {
  ...(cloud ? { NODEDROP_EDITION: 'cloud', CLOUD_BASE_DOMAIN: 'nodedrop.test', AUTH_REGISTER_MAX_REQUESTS: '20' } : {}),
  NODE_ENV: 'production', DATABASE_URL: 'postgresql://postgres:' + password + '@postgres:5432/node_drop',
  REDIS_HOST: 'redis', REDIS_URL: 'redis://redis:6379', FRONTEND_URL: origin,
  BETTER_AUTH_URL: origin, CORS_ORIGIN: origin, BETTER_AUTH_SECRET: secret(),
  CREDENTIAL_ENCRYPTION_KEY: secret(), JWT_SECRET: secret(), GENERATE_NODE_EMBEDDINGS: 'false',
};
const check = command => ({ test: ['CMD-SHELL', command], interval: '3s', timeout: '4s', retries: 30 });
const ready = { condition: 'service_healthy' };
const mailKey = secret();
const mailPort = cloud ? await availablePort() : null;
const services = {
  ...(cloud ? {
    // All messages stay in this ephemeral test container. It has no provider credentials.
    mailroom: {
      image, environment: { EXPECTED: mailKey },
      ports: ['127.0.0.1:' + mailPort + ':3499'],
      command: ['bun', '-e', `
        const messages = new Map();
        Bun.serve({ port: 3499, async fetch(req) {
          const url = new URL(req.url);
          if (req.method === "GET") return Response.json(messages.get(url.searchParams.get("to")) ?? null);
          const m = await req.json();
          if (url.pathname !== "/v1/send" || req.headers.get("authorization") !== "Bearer " + process.env.EXPECTED ||
            m.template !== "verification-code" || m.locale !== "en" || m.data.minutes !== 10 || !m.to.endsWith("@example.test"))
            return new Response(null, {status:400});
          if (m.to.startsWith("failed-")) return Response.json({status:"failed"});
          if (m.to.startsWith("blocked-")) return Response.json({status:"suppressed"});
          messages.set(m.to, m.data.code);
          return Response.json({status:"sent"});
        }});
      `],
      healthcheck: check('curl -fsS http://127.0.0.1:3499/'),
    },
  } : {}),
  postgres: {
    image: 'pgvector/pgvector:pg15', environment: { POSTGRES_PASSWORD: password, POSTGRES_DB: 'node_drop' },
    healthcheck: check('pg_isready -U postgres -d node_drop'),
  },
  redis: { image: 'redis:7-alpine', healthcheck: check('redis-cli ping') },
  nodedrop: {
    image, environment: { ...environment, WORKER_MODE: 'api-only',
      ...(cloud ? { MAILROOM_URL: 'http://mailroom:3499', MAILROOM_API_KEY: mailKey, CLOUD_RESERVED_SLUGS: "updates" } : {}),
    },
    ports: ['127.0.0.1:' + localPort + ':5678'], depends_on: { postgres: ready, redis: ready },
    healthcheck: check('curl -fsS http://127.0.0.1:5678/health'),
  },
  'nodedrop-worker': {
    image, command: ['bun', 'src/worker.ts'], environment: { ...environment, WORKER_MODE: 'worker-only' },
    depends_on: { nodedrop: ready }, healthcheck: check("grep -q 'Worker started successfully' logs/combined.log"),
  },
};
const args = ['compose', '-p', project, '-f', override];
function compose(commands, input) {
  return execFileSync("docker", [...args, ...commands], {
    input, encoding: "utf8", timeout: 150000, stdio: ["pipe", "pipe", "inherit"],
  }).trim();
}
const database = "node_drop";
const sql = input => compose(["exec", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
  "-U", "postgres", "-d", database], input);
let base;
async function account() {
  let cookie = "", ws = "";
  const email = randomUUID() + "@example.com", password = secret();
  async function call(path, body, expected = [200, 201, 202], workspace = ws, method = body ? "POST" : "GET") {
    const response = await fetch(base + "/api/" + path, {
      method, signal: AbortSignal.timeout(15000),
      headers: { origin, cookie, "content-type": "application/json",
        ...(workspace ? { "x-workspace-id": workspace } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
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
  return { call, ws, email, password, user: created.user.id };
}

function enqueue(account, flow) {
  // Submit directly to the real queue, so a fallback to an in-process run cannot mask a worker failure.
  const input = JSON.stringify({ workflowId: flow.id, userId: account.user, triggerNodeId: 'start',
    nodes: flow.nodes, connections: flow.connections, options: { workspaceId: account.ws, saveToDatabase: true } });
  const result = compose(['exec', '-T', 'nodedrop', 'bun', '-'],
    'import { getExecutionQueueService } from "./src/services/execution/ExecutionQueueService";\n' +
    'const queue = getExecutionQueueService(); await queue.initialize();\n' +
    'const id = await queue.createExecutionJob(' + input + '); console.log("queued:" + id); process.exit(0);');
  const id = result.match(/queued:([a-f0-9-]+)/i)?.[1];
  assert.ok(id);
  return { executionId: id, status: 'queued' };
}
async function run() {
  compose(['up', '--wait', '--wait-timeout', '110', '--no-build', '-d']);
  base = 'http://127.0.0.1:' + localPort;
  if (cloud) {
    const { verifyCloud } = await import('./cloud-routing.mjs');
    await verifyCloud(localPort, async email => {
      const url = new URL('http://127.0.0.1:' + mailPort);
      url.searchParams.set('to', email);
      return (await fetch(url)).json();
    }, sql);
    const test = readFileSync(new URL('./cloud-billing.mjs', import.meta.url), 'utf8');
    const output = compose(['exec', '-T', 'nodedrop', 'bun', '-'], test);
    assert.ok(output.includes('PASS billing'), 'Billing lifecycle test did not complete');
    console.log('PASS billing ownership, checkout, portal, signed events, renewals, failures and cancellation');
    return;
  }
  const a = await account();
  const b = await account();
  if (process.argv.includes("--marketplace")) {
    const { verifyMarketplace } = await import("./marketplace-smoke.mjs");
    return verifyMarketplace(a, b, origin, enqueue);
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
    const job = enqueue(a, flow);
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
  throw Error('Choose --cloud, --catalog or --marketplace');
}

writeFileSync(override, JSON.stringify({ services }), { mode: 0o600 });
try {
  await run();
} catch (error) {
  const logs = compose(['logs', '--no-color', '--tail', '120', 'nodedrop', 'nodedrop-worker']);
  for (const line of logs.split('\n').filter(line => /error|failed|cannot|undefined|unhealthy|started|registered|started|invalid|missing/i.test(line))) {
    if (!/password|secret|credential|token|key|@|postgres:|https?:|request.body/i.test(line)) console.error(line.slice(0, 180));
  }
  throw error;
} finally {
  compose(['down', '--volumes', '--timeout', '3']);
  unlinkSync(override);
  rmdirSync(directory);
}
