// Run from the Compose host with the project's COMPOSE_FILE and COMPOSE_PROJECT_NAME.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { createTransport } = createRequire(new URL("../backend/package.json", import.meta.url))("nodemailer");

function positive(value, fallback) {
  const number = Number(value ?? fallback);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid monitor threshold");
  return number;
}

function release(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._+-]{1,128}$/.test(value) ? value : "unknown";
}

// Return only bounded operational fields. Never include a raw response or
// the worker's environment in monitor output or alert text.
export function heartbeatSample(heartbeat, now = Date.now()) {
  const ageMs = now - heartbeat.timestamp;
  if (!Number.isSafeInteger(heartbeat.timestamp) || heartbeat.timestamp < 0 || ageMs < 0 ||
      typeof heartbeat.workerId !== "string" ||
      !/^[a-zA-Z0-9._-]{1,128}$/.test(heartbeat.workerId ?? "")) throw new Error("Invalid heartbeat");
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  return {
    workerId: heartbeat.workerId, ageMs,
    healthy: heartbeat.isRunning === true && ageMs < 30000,
    concurrency: count(heartbeat.concurrency), activeJobs: count(heartbeat.activeJobs),
    processedJobs: count(heartbeat.processedJobs), failedJobs: count(heartbeat.failedJobs),
    version: release(heartbeat.version), revision: release(heartbeat.revision),
  };
}

export async function inspectServices(origin, compose, settings, metrics) {
  const state = {};
  try {
    const response = await fetch(new URL("/readyz", origin), { signal: AbortSignal.timeout(7000), redirect: "error" });
    state.readiness = response.status !== 200;
    if (metrics) {
      const health = await response.json();
      metrics.api = { ready: !state.readiness, revision: release(health.revision), version: release(health.version) };
    }
  } catch {
    state.readiness = true;
  }
  try {
    const workers = compose(["ps", "--status", "running", "--format", "{{.Health}}|{{.Name}}", "nodedrop-worker"]);
    const running = workers.split(/\r?\n/).filter(Boolean);
    let healthy = 0;
    if (metrics) metrics.workers = [];
    for (const line of running) {
      const [health, name] = line.trim().split("|");
      if (metrics) {
        const index = name?.match(/[-_](\d+)$/)?.[1];
        if (!index) throw new Error("Worker index unavailable");
        const content = compose(["exec", "-T", "--index", index, "nodedrop-worker", "cat", "/tmp/worker-heartbeat"]);
        const sample = heartbeatSample(JSON.parse(content));
        metrics.workers.push(sample);
        if (!sample.healthy) continue;
      }
      if (health === "healthy") healthy++;
    }
    state.workers = healthy < positive(settings.MIN_WORKERS, 1);
  } catch {
    state.workers = true;
  }
  const depth = positive(settings.MAX_PENDING, 10);
  const age = positive(settings.MAX_PENDING_SECONDS, 60);
  try {
    const result = compose(["exec", "-T", "postgres", "psql", "-XqAt", "-U", "postgres", "-d", "node_drop",
      "-c", "select count(*), coalesce(extract(epoch from now()-min(started_at)),0) from executions where status='QUEUED'"]);
    const [count, seconds] = result.split("|").map(Number);
    if (!Number.isFinite(count) || !Number.isFinite(seconds)) throw new Error("Invalid queue sample");
    if (metrics) metrics.queue = { pending: count, oldestSeconds: seconds };
    state.queue = count >= depth || seconds >= age;
    state.database = false;
  } catch {
    state.database = true; // Unknown queue state must not resolve an existing queue incident.
  }
  return state;
}

const advice = {
  readiness: "Check API readiness, PostgreSQL and Redis connectivity.",
  workers: "Check dedicated worker health, heartbeat and replica count.",
  queue: "Check queue age and depth, then inspect worker progress before scaling.",
  database: "Check database availability and permissions for monitoring.",
};

export async function notifyChanges(state, settings) {
  const { ALERT_STATE: file, ALERT_TO: to, SMTP_HOST: host, SMTP_FROM: from, SMTP_USER: user, SMTP_PASSWORD: pass } = settings;
  const port = positive(settings.SMTP_PORT, 587);
  const mailbox = /^[^\s<>,;@]+@[^\s<>,;@]+$/;
  if (!file || !host || !to || !from || !mailbox.test(to) || !mailbox.test(from) ||
      port > 65535 || !!user !== !!pass) throw new Error("Invalid alert settings");
  const current = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const transport = createTransport({
    host, port, secure: port === 465,
    requireTLS: port !== 465 && !(host === "127.0.0.1" && settings.SMTP_REQUIRE_TLS === "false"),
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  for (const [service, message] of Object.entries(advice)) {
    const firing = state[service];
    if (typeof firing !== "boolean" || !!current[service] === firing) continue;
    const subject = "NodeDrop " + (firing ? "alert" : "resolved") + " - " + service;
    await transport.sendMail({ from, to, subject, text: firing ? message : "The check is healthy again." });
    current[service] = firing;
    const temporary = file + "." + process.pid + ".tmp";
    writeFileSync(temporary, JSON.stringify(current), { mode: 0o600 });
    renameSync(temporary, file);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const origin = new URL(process.env.PUBLIC_URL);
    if (!process.env.COMPOSE_PROJECT_NAME || !process.env.COMPOSE_FILE) throw new Error("Missing Compose target");
    const compose = args => execFileSync("docker", ["compose", ...args], {
      encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const metrics = {};
    const sample = await inspectServices(origin, compose, process.env, metrics);
    console.log(JSON.stringify({ alerts: sample, metrics }));
    await notifyChanges(sample, process.env);
  } catch {
    console.error("NodeDrop monitor failed. Check settings, state directory and SMTP delivery.");
    process.exitCode = 1;
  }
}
