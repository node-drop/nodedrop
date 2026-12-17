// Run from the repository root with Node 22+ and a locally built image.
// Creates a fresh, randomly named Compose project and removes only that project's volumes.
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
const origin = "https://cloud.nodedrop.test";
const password = secret();
const environment = {
  NODEDROP_EDITION: 'cloud', CLOUD_BASE_DOMAIN: 'nodedrop.test', AUTH_REGISTER_MAX_REQUESTS: '20',
  NODE_ENV: 'production', DATABASE_URL: 'postgresql://postgres:' + password + '@postgres:5432/node_drop',
  REDIS_HOST: 'redis', REDIS_URL: 'redis://redis:6379', FRONTEND_URL: origin,
  BETTER_AUTH_URL: origin, CORS_ORIGIN: origin, BETTER_AUTH_SECRET: secret(),
  CREDENTIAL_ENCRYPTION_KEY: secret(), JWT_SECRET: secret(), GENERATE_NODE_EMBEDDINGS: 'false',
};
const check = command => ({ test: ['CMD-SHELL', command], interval: '3s', timeout: '4s', retries: 30 });
const ready = { condition: 'service_healthy' };
const mailKey = secret();
const mailPort = await availablePort();
const services = {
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
  postgres: {
    image: 'pgvector/pgvector:pg15', environment: { POSTGRES_PASSWORD: password, POSTGRES_DB: 'node_drop' },
    healthcheck: check('pg_isready -U postgres -d node_drop'),
  },
  redis: { image: 'redis:7-alpine', healthcheck: check('redis-cli ping') },
  nodedrop: {
    image, environment: { ...environment, WORKER_MODE: 'api-only',
      MAILROOM_URL: 'http://mailroom:3499', MAILROOM_API_KEY: mailKey, CLOUD_RESERVED_SLUGS: "updates",
    },
    ports: ['127.0.0.1:' + localPort + ':5678'], depends_on: { postgres: ready, redis: ready },
    healthcheck: check('curl -fsS http://127.0.0.1:5678/health'),
  },
  'nodedrop-worker': {
    image, command: ['bun', 'src/worker.ts'], environment: { ...environment, WORKER_MODE: 'worker-only' },
    depends_on: { nodedrop: ready }, healthcheck: { ...check('true'), test: ["CMD", "bun", "-e", "if (Date.now() - require('node:fs').statSync('/tmp/worker-heartbeat').mtimeMs > 30000) process.exit(1)"] },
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
async function run() {
  compose(['up', '--wait', '--wait-timeout', '110', '--no-build', '-d']);
  async function expectWorkers(expected) {
    for (let attempt = 0; attempt < 75; attempt++) {
      const response = await fetch("http://127.0.0.1:" + localPort + "/health", {signal: AbortSignal.timeout(3000)});
      assert.equal(response.status, 200);
      const health = await response.json();
      assert.equal(health.worker, null);
      if (health.dedicatedWorkers === expected) return;
      await delay(500);
    }
    assert.fail("Expected " + expected + " dedicated workers");
  }
  await expectWorkers(1);
  compose(["stop","nodedrop-worker"]);
  await expectWorkers(0);
  compose(["start","nodedrop-worker"]);
  await expectWorkers(1);
  console.log("PASS API observed dedicated worker stop and restart");
  {
    const { verifyCloud } = await import('./cloud-routing.mjs');
    await verifyCloud(localPort, async email => {
      const url = new URL('http://127.0.0.1:' + mailPort);
      url.searchParams.set('to', email);
      return (await fetch(url)).json();
    }, sql, compose(["exec","-T","nodedrop","openssl","req","-x509","-newkey","rsa:2048","-nodes",
      "-days","1","-subj","/CN=*.nodedrop.test","-keyout","/dev/stdout","-out","/dev/stdout"]));
    const test = readFileSync(new URL('./cloud-billing.mjs', import.meta.url), 'utf8');
    const output = compose(['exec', '-T', 'nodedrop', 'bun', '-'], test);
    assert.ok(output.includes('PASS billing'), 'Billing lifecycle test did not complete');
    console.log('PASS billing ownership, checkout, portal, signed events, renewals, failures and cancellation');
    return;
  }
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
