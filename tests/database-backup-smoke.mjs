import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, readdirSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Only this ephemeral database is reachable. No host ports or existing volumes.
const dir = mkdtempSync(join(tmpdir(), "nd-dump-"));
const cli = fileURLToPath(new URL("../ops/database-backup.mjs", import.meta.url));
const env = { ...process.env, COMPOSE_FILE: join(dir, "test.yml"),
  COMPOSE_PROJECT_NAME: "nddump" + randomBytes(8).toString("hex"),
  POSTGRES_PASSWORD: randomBytes(32).toString("hex") };
delete env.BACKUP_KEY;
writeFileSync(env.COMPOSE_FILE, JSON.stringify({
  services: { postgres: {
    image: "pgvector/pgvector:pg15", environment: ["POSTGRES_PASSWORD", "POSTGRES_DB=node_drop"],
    healthcheck: { test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "node_drop"],
      interval: "2s", timeout: "2s", retries: 30 },
  } },
}));
const compose = (...args) => execFileSync("docker", ["compose", ...args],
  { cwd: dir, env, encoding: "utf8", timeout: 100000 }).trim();
const sql = (db, command) => compose("exec", "-T", "postgres", "psql", "-U", "postgres",
  "-XqAt", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", command);
const key = randomBytes(32).toString("hex");
const run = (db, ...args) => execFileSync(process.execPath, [cli, ...args, "--compose"], {
  cwd: dir, env: { ...env, PGDATABASE: db, BACKUP_KEY: key, BACKUP_DIR: dir, BACKUP_KEEP: "2" },
  encoding: "utf8", timeout: 60000,
}).trim();
try {
  compose("up", "--wait", "--wait-timeout", "80", "-d", "postgres");
  sql("node_drop", "create table fixture (id integer primary key)");
  for (let id = 1; id <= 3; id++) {
    sql("node_drop", "insert into fixture values (" + id + ")");
    run("node_drop", "backup");
  }
  const files = readdirSync(dir).filter(name => name.endsWith(".ndpg")).sort();
  assert.equal(files.length, 2);
  const newest = JSON.parse(run("node_drop", "check"));
  assert.equal(newest.name, files[1]);
  sql("node_drop", "insert into fixture values (4)");
  for (const [index, file] of files.entries()) {
    const target = "nd_restore_test_" + index;
    sql("node_drop", "create database " + target);
    run(target, "restore", file);
    assert.equal(sql(target, "select count(*) from fixture"), String(index + 2));
  }
  assert.equal(sql("node_drop", "select count(*) from fixture"), "4");
  console.log("PASS local Compose backup, age, retention and both isolated restores");
} finally {
  compose("down", "--volumes", "--timeout", "10");
  for (const name of readdirSync(dir)) unlinkSync(join(dir, name));
  rmdirSync(dir);
}
