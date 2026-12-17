import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { run } from "../ops/code-runner.mjs";

const signal = new AbortController().signal;
const job = { language: "javascript", items: [{ value: 7 }], timeout: 8000 };
const inspect = () => execFileSync("docker", ["ps", "-aq", "--filter", "name=^/nd-code-"], { encoding: "utf8" }).trim();
const before = inspect();
process.env.PRIVATE_TEST_VALUE = "private";
assert.deepEqual(await run({ ...job, code: "return [items[0].value,process.getuid(),!!process.env.PRIVATE_TEST_VALUE]" }, signal), [7, 65534, false]);
assert.deepEqual(await run({ ...job, language: "python",
  code: "import json,os,socket;print(json.dumps([items[0]['value'],os.getuid(),os.getenv('PRIVATE_TEST_VALUE'),socket.if_nameindex()]))" }, signal),
  [7, 65534, null, [[1, "lo"]]]);
await assert.rejects(run({ ...job, language: "python", code: "open('/tmp/write','w')" }, signal), /Runtime error/);
await assert.rejects(run({ ...job, code: "return 'x'.repeat(1048577)" }, signal), /Output too large/);
await assert.rejects(run({ ...job, timeout: 1400, code: "while(true){}" }, signal), /Deadline/);
await assert.rejects(run({ ...job, language: "python", code: "while True: pass" }, AbortSignal.timeout(1400)), /Cancelled/);
assert.equal(inspect(), before);
console.log("PASS processes run unprivileged with no inherited application secret, only loopback, read-only storage and bounded results. Timeout and cancellation removed runners.");
