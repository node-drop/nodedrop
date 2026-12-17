export function positiveSetting(name: string, fallback: number, max = 86400000) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0 || value > max) throw new Error("Invalid " + name);
  return value;
}

export const nodeTimeout = positiveSetting("NODE_TIMEOUT_MS", 30000);
export const workflowTimeout = positiveSetting("WORKFLOW_TIMEOUT_MS", 300000);

export class DeadlineError extends Error {
  constructor() { super("Execution deadline exceeded"); }
}

// Bound a single active segment. Durable waits get a fresh budget on resume.
export async function bounded<T>(run: (signal: AbortSignal) => Promise<T>, ms: number, parent?: AbortSignal) {
  if (ms <= 0 || parent?.aborted) throw new DeadlineError();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, ms);
  parent?.addEventListener("abort", cancel, { once: true });
  try {
    const stop = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new DeadlineError()), { once: true });
    });
    return await Promise.race([stop, run(controller.signal)]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}
