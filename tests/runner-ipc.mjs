// Run inside the candidate to exercise Bun's Unix transport and the actual Code node.
// The host-side container and cancellation checks run separately in code-runner.mjs.
import { strict as assert } from "node:assert";
import { CodeNode } from "./src/nodes/Code/Code.node";

const parameters = { language: "javascript", code: "return items", timeout: 2000 };
const context = { getNodeParameter: name => parameters[name] };
const execute = () => CodeNode.execute.call(context, { main: [{ json: { n: 1 } }] });
delete process.env.CODE_RUNNER_SOCKET;
await assert.rejects(execute, /disabled/);
const unix = "/tmp/ipc-" + crypto.randomUUID() + ".sock";
const server = Bun.serve({ unix, async fetch(request) {
  const job = await request.json();
  assert.equal(new URL(request.url).pathname, "/run");
  assert.deepEqual(job, { ...parameters, items: [{ n: 1 }] });
  return Response.json([{ n: 2 }]);
}});
try {
  process.env.CODE_RUNNER_SOCKET = unix;
  assert.deepEqual(await execute(), [{ main: [{ json: { n: 2 } }] }]);
  console.log("PASS production Code node disabled by default and isolated IPC round trip");
} finally {
  server.stop(true);
}
process.exit(0);
