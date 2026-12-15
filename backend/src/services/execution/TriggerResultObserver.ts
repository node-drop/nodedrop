import type { ExecutionResult } from "../../types/database";
import { getExecutionStateStore } from "./ExecutionStateStore";

type Pending = {
  finish: (result: ExecutionResult) => void;
  deadline: number;
  reading: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

// The caller owns its completion callback. No callback or client socket goes
// into the queue. Redis events wake this process and a slow recheck handles
// a terminal event arriving before registration or during a reconnect.
const pending = new Map<string, Pending>();

export function observeTrigger(id: string, finish: Pending["finish"], timeout = 300000) {
  pending.set(id, { finish, deadline: Date.now() + timeout, reading: false });
  void refreshTrigger(id);
}

export async function refreshTrigger(id: string) {
  const entry = pending.get(id);
  if (!entry || entry.reading) return;
  entry.reading = true;
  clearTimeout(entry.timer);
  let result: ExecutionResult | undefined;
  try {
    const store = getExecutionStateStore();
    const status = await store.getStatus(id);
    if (status === "completed") {
      const [outputs, context] = await Promise.all([store.getAllNodeOutputs(id), store.getState(id)]);
      // Redis hashes do not promise insertion order. Put the terminal node
      // last for webhook callers requesting the last node's response.
      const last = context?.lastCompletedNodeId;
      if (last && outputs.has(last)) {
        const value = outputs.get(last);
        outputs.delete(last);
        outputs.set(last, value);
      }
      const nodeResults = Object.fromEntries([...outputs].map(([key, data]) => [key, { success: true, data }]));
      result = { success: true, data: { executionId: id, executionData: { nodeResults } } };
    } else if (status === "failed" || status === "cancelled") {
      result = { success: false, error: { message: "Workflow " + status, timestamp: new Date() } };
    }
  } catch {
    // Retry an unavailable result store without replaying the workflow.
  }
  entry.reading = false;
  if (!result && Date.now() >= entry.deadline) {
    result = { success: false, error: { message: "Trigger result timeout", timestamp: new Date() } };
  }
  if (result) {
    pending.delete(id);
    entry.finish(result);
  } else {
    entry.timer = setTimeout(() => { void refreshTrigger(id); }, 1000);
    entry.timer.unref();
  }
}
