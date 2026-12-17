// A separate Bun process in the disposable API container. Never changes the running server's queue.
import assert from "node:assert/strict";
import { Queue } from "bullmq";
import { ExecutionQueueService } from "./src/services/execution/ExecutionQueueService";
import { getExecutionStateStore } from "./src/services/execution/ExecutionStateStore";

const queue = ExecutionQueueService.getInstance();
const state = getExecutionStateStore();
await queue.initialize();
let attempted;
const original = Queue.prototype.add;
try {
  Queue.prototype.add = async function (name, data) {
    assert.equal(name, "execute-workflow");
    attempted = data.executionId;
    assert.ok(await state.getState(attempted));
    throw new Error("Synthetic enqueue rejection");
  };
  await assert.rejects(queue.createExecutionJob({
    workflowId: fixture.flow, userId: fixture.user, triggerNodeId: "start",
    nodes: [{ id: "start", type: "manual-trigger", name: "Start", parameters: {} }], connections: [],
    options: { workspaceId: fixture.ws, saveToDatabase: true },
  }), /Synthetic enqueue rejection/);
} finally {
  Queue.prototype.add = original;
}
assert.ok(attempted);
assert.equal(await state.getState(attempted), null);
assert.ok(!(await queue.getJob(attempted)));
console.log("PASS rejected enqueue removed Redis state and left no job");
process.exit(0);
