// Run on a dedicated, unprivileged runner host, outside NodeDrop.
// The app can only access the private IPC socket, never the Docker daemon.
import { randomUUID } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { chmodSync } from "node:fs";

const limit = 1024 * 1024;
const runtimes = {
  javascript: ["node:24-bookworm-slim", "node", "-e",
    'const {items,code}=JSON.parse(require("fs").readFileSync(0,"utf8"));' +
    'const AsyncFunction=(async()=>{}).constructor;new AsyncFunction("items",code)(items)' +
    '.then(value=>process.stdout.write(JSON.stringify(value))).catch(()=>process.exit(1))'],
  python: ["python:3.13-alpine", "python3", "-I", "-B", "-c",
    'import sys,json; job=json.load(sys.stdin); exec(job["code"],{"items":job["items"]})'],
};

export async function run(job, signal) {
  if (!["javascript", "python"].includes(job.language) || typeof job.code !== "string" ||
      !Array.isArray(job.items) || signal.aborted) throw Error("Invalid job");
  const input = JSON.stringify({ code: job.code, items: job.items });
  if (Buffer.byteLength(input) > limit) throw Error("Input too large");
  const name = "nd-code-" + randomUUID();
  const ms = Math.min(30000, Math.max(100, Number(job.timeout) || 30000));
  const child = spawn("docker", ["run", "--pull=never", "--rm", "-i", "--name", name,
    "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--pids-limit=32", "--cpus=0.5", "--memory=128m", "--memory-swap=128m",
    "--user=65534:65534", "--ulimit", "nofile=64:64", "--log-driver=none",
    runtimes[job.language][0], "timeout", "-s", "KILL", "30", ...runtimes[job.language].slice(1)], { stdio: ["pipe", "pipe", "ignore"] });
  let timer, cancel;
  try {
    return await new Promise((resolve, reject) => {
      const chunks = [];
      let length = 0;
      cancel = () => reject(Error("Cancelled"));
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(() => reject(Error("Deadline exceeded")), ms);
      child.on("error", reject);
      child.stdout.on("data", chunk => {
        length += chunk.length;
        if (length > limit) reject(Error("Output too large"));
        else chunks.push(chunk);
      });
      child.on("close", status => {
        if (status !== 0) return reject(Error("Runtime error"));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
        catch { reject(Error("Invalid result")); }
      });
      child.stdin.on("error", reject);
      child.stdin.end(input);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    if (child.exitCode === null) {
      child.kill("SIGKILL");
      await new Promise(resolve => execFile("docker", ["rm", "-f", name], { timeout: 5000 }, resolve));
    }
  }
}

export function runner() {
  let busy = false;
  return createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/run") return res.writeHead(404).end();
    if (busy) return res.writeHead(503).end();
    busy = true;
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > limit) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const result = await run(JSON.parse(Buffer.concat(chunks).toString()), controller.signal);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
    } catch {
      res.writeHead(422).end();
    } finally { busy = false; }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const socket = process.env.CODE_RUNNER_SOCKET;
  if (!socket?.startsWith("/")) throw Error("Set CODE_RUNNER_SOCKET to a private absolute socket path");
  process.umask(0o077);
  const server = runner();
  server.requestTimeout = 10000;
  server.listen(socket, () => chmodSync(socket, 0o660));
}
