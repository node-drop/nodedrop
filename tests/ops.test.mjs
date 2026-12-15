import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { seal, unseal, saveArchive, checkLatest } from "../ops/database-backup.mjs";
import { mkdtempSync, readdirSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heartbeatSample, inspectServices } from "../ops/health-monitor.mjs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

test("encrypted custom archives reject invalid headers, corruption and incorrect keys", () => {
  const key = randomBytes(32).toString("hex");
  const raw = Buffer.concat([Buffer.from("PGDMP"), randomBytes(4096)]);
  const first = seal(raw, key);
  assert.notDeepEqual(first, seal(raw, key));
  assert.deepEqual(unseal(first, key), raw);
  assert.throws(() => seal(Buffer.from("plain SQL"), key));
  assert.throws(() => seal(raw, "short"));
  assert.throws(() => unseal(first, randomBytes(32).toString("hex")));
  for (const index of [0, 5, 17, first.length - 1]) {
    const changed = Buffer.from(first);
    changed[index] ^= 1;
    assert.throws(() => unseal(changed, key));
  }
});

test("local retention ignores incomplete writes and checks the newest archive before reporting healthy", t => {
  const dir = mkdtempSync(join(tmpdir(), "nd-retention-"));
  t.after(() => {
    for (const name of readdirSync(dir)) unlinkSync(join(dir, name));
    rmdirSync(dir);
  });
  const key = randomBytes(32).toString("hex");
  const raw = Buffer.concat([Buffer.from("PGDMP"), randomBytes(512)]);
  const now = Date.now();
  assert.throws(() => checkLatest(dir, key), /No local/);
  for (const time of [now-2, now-1, now]) saveArchive(dir, raw, key, 2, time);
  assert.deepEqual(readdirSync(dir).sort(), ["nodedrop-" + (now-1) + ".ndpg", "nodedrop-" + now + ".ndpg"]);
  writeFileSync(join(dir, "nodedrop-" + (now+1) + ".ndpg.partial"), raw);
  assert.throws(() => saveArchive(dir, raw, key, 1, now), /clock/);
  assert.throws(() => saveArchive(dir, raw, key, 0), /retention/);
  assert.equal(checkLatest(dir, key, now + 86399999).ageMs, 86399999);
  assert.throws(() => checkLatest(dir, key, now + 86400000), /24-hour/);
  assert.throws(() => checkLatest(dir, key, now - 1), /24-hour/);
  assert.throws(() => checkLatest(dir, randomBytes(32).toString("hex")));
  writeFileSync(join(dir, "nodedrop-" + now + ".ndpg"), raw);
  assert.throws(() => checkLatest(dir, key));
});

test("restore rejects the application database and paths outside the backup directory", () => {
  const cli = fileURLToPath(new URL("../ops/database-backup.mjs", import.meta.url));
  for (const [database, archive] of [
    ["node_drop", "nodedrop-1234567890123.ndpg"],
    ["nd_restore_test", "../nodedrop-1234567890123.ndpg"],
  ]) {
    assert.throws(() => execFileSync(process.execPath, [cli, "restore", archive], {
      env: { ...process.env, BACKUP_KEY: randomBytes(32).toString("hex"), PGDATABASE: database, BACKUP_DIR: "." },
      stdio: "pipe",
    }), /Use backup or restore/);
  }
});

test("worker samples reject invalid timestamps and omit arbitrary payloads", () => {
  const data = { workerId: "worker-1", timestamp: 1000, isRunning: true, version: "1.2.3",
    revision: "abc123", activeJobs: 3, input: "private", failedJobs: { value: "private" } };
  const result = heartbeatSample(data, 30999);
  assert.equal(result.healthy, true);
  assert.equal(result.ageMs, 29999);
  assert.equal(result.activeJobs, 3);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(heartbeatSample(data, 31000).healthy, false);
  assert.equal(heartbeatSample({ ...data, isRunning: false }, 1000).healthy, false);
  assert.throws(() => heartbeatSample(data, 999));
  assert.throws(() => heartbeatSample({ ...data, timestamp: null }, 2000));
});

test("alert thresholds include age and preserve unknown queue state on database failure", async t => {
  const server = createServer((_, response) => response.writeHead(200).end());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const inspect = row => inspectServices(base, args => args[0] === "ps" ? "healthy" : row, { MIN_WORKERS: "2" });
  assert.deepEqual(await inspect("9|59"), { readiness: false, workers: true, queue: false, database: false });
  assert.equal((await inspect("10|1")).queue, true);
  assert.equal((await inspect("1|60")).queue, true);
  assert.deepEqual(await inspect("malformed"), { readiness: false, workers: true, database: true });
});
