import { request } from "node:http";
import type { NodeExecutionContext } from "../../types/node.types";

export async function runIsolated(
  job: { language: string; code: string; items: unknown[]; timeout: number },
  context: Pick<NodeExecutionContext, "signal" | "isCancelled">
): Promise<unknown> {
  const socketPath = process.env.CODE_RUNNER_SOCKET;
  if (!socketPath?.startsWith("/")) throw new Error("Code execution is disabled until an isolated runner is configured");
  const input = JSON.stringify(job);
  if (Buffer.byteLength(input) > 1024 * 1024) throw new Error("Code input too large");
  const timeout = Math.min(30000, Math.max(100, Number(job.timeout) || 30000));
  const stop = new AbortController();
  const cancel = () => stop.abort();
  if (context.signal?.aborted || await context.isCancelled?.()) throw new Error("Code cancelled");
  context.signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, timeout + 1000);
  let checking = false;
  const poll = context.isCancelled && setInterval(async () => {
    if (checking) return;
    checking = true;
    try { if (await context.isCancelled?.()) cancel(); }
    catch { cancel(); }
    finally { checking = false; }
  }, 200);
  try {
    return await new Promise((resolve, reject) => {
      const req = request({ socketPath, path: "/run", method: "POST", signal: stop.signal,
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(input) } }, res => {
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("error", reject);
        res.on("data", chunk => {
          size += chunk.length;
          if (size > 1024 * 1024) res.destroy(new Error("Result too large"));
          else chunks.push(chunk);
        });
        res.on("end", () => {
          if (res.statusCode !== 200) return reject(new Error("Runner rejected request"));
          try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
          catch { reject(new Error("Invalid runner response")); }
        });
      });
      req.on("error", reject);
      req.end(input);
    });
  } catch {
    throw new Error(stop.signal.aborted ? "Code cancelled or timed out" : "Isolated code execution failed");
  } finally {
    context.signal?.removeEventListener("abort", cancel);
    clearTimeout(timer);
    if (poll) clearInterval(poll);
  }
}
