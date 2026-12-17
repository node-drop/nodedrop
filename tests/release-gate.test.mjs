import assert from "node:assert/strict";
import test from "node:test";
import { verifyCandidate } from "./verify-candidate.mjs";

const id = "sha256:" + "a".repeat(64);

test("a failing worker drill stops the gate before an image can be published", () => {
  let verified;
  const flags = [];
  assert.throws(() => {
    verified = verifyCandidate("local", true, (program, args) => {
      if (program === "docker") return id;
      flags.push(...args);
      if (args.includes("--interrupt")) throw new Error("deliberate test failure");
    });
  }, /deliberate test failure/);
  assert.equal(verified, undefined);
  assert.ok(!flags.includes("--pilot"));
});

test("retagging the candidate during the last check invalidates the run", () => {
  let current = id;
  assert.throws(() => verifyCandidate("local", true, (program, args) => {
    if (program === "docker") return current;
    if (args.includes("--pilot")) current = "sha256:" + "b".repeat(64);
  }), /changed during testing/);
});

test("the release runs every pull request drill and the pilot", () => {
  function collect(release) {
    const calls = [];
    assert.equal(verifyCandidate("local", release, (program, args) => {
      if (program === "docker") return id;
      calls.push(args);
    }), id);
    return calls;
  }
  const pr = collect(false);
  assert.ok(pr.flat().includes("--operations"));
  assert.ok(pr.flat().includes("--cloud"));
  assert.ok(pr.flat().includes("--marketplace"));
  assert.ok(pr.flat().includes("--wait"));
  assert.ok(pr.flat().includes("--triggers"));
  assert.ok(pr.flat().includes("--provider-cancel"));
  assert.ok(pr.flat().includes("tests/installer-smoke.mjs"));
  assert.ok(pr.flat().includes("tests/database-backup-smoke.mjs"));
  assert.ok(pr.flat().includes("tests/staging-smoke.mjs"));
  assert.deepEqual(collect(true), [...pr, ["tests/production-smoke.mjs", "local", "--capacity"], ["tests/production-smoke.mjs", "local", "--mixed"], ["tests/production-smoke.mjs", "local", "--pilot"]]);
});
