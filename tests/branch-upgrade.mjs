// Run via --schema in the disposable Compose project only. Reproduce the two
// histories at their original timestamps, including the staging-only retry DDL.
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "postgres");
assert.equal(url.pathname, "/node_drop");
const billing = process.argv.at(-1) === "billing";
const name = billing ? "nd_cloud_history" : "nd_retry_history";
url.pathname = "/" + name;
process.env.DATABASE_URL = url.href;
const { db } = await import("./src/db/client");
const query = async text => (await db.execute(sql.raw(text))).rows;
const scalar = async text => Object.values((await query(text))[0])[0];
assert.equal(await scalar("select current_database()"), name);
assert.equal(await scalar("select to_regclass('users')"), null);

const migrationsFolder = "./src/db/migrations";
const journal = JSON.parse(readFileSync(join(migrationsFolder,"meta/_journal.json")));
const early = mkdtempSync(join(tmpdir(), "nd-history-"));
mkdirSync(join(early,"meta"));
const entries = journal.entries.slice(0, 6);
assert.equal(entries[5].tag, "0005_workspace_billing");
assert.equal(entries[5].when, 1797292800000);
if (!billing) entries[5] = { ...entries[5], tag: "0005_execution_retry", when: 1766759615642 };
writeFileSync(join(early,"meta/_journal.json"), JSON.stringify({...journal, entries}));
for (const {tag} of entries) {
  const original = tag === "0005_execution_retry" ? "0006_execution_retry" : tag;
  copyFileSync(join(migrationsFolder, original + ".sql"), join(early, tag + ".sql"));
}
await query("create extension vector");
await query("create function public.cuid() returns text language sql volatile as $$select 'c'||replace(gen_random_uuid()::text,'-','')$$");
await migrate(db, {migrationsFolder: early});
const { verifyMigrations } = await import("./src/db/migrate");
assert.equal((await verifyMigrations()).valid, false);
await query("insert into users(id,email,name) values('owner','owner@example.com','Owner')");
await query("insert into accounts(id,user_id,account_id,provider_id,expires_at) values('oauth','owner','sample','fixture','2031-02-03 04:05:06')");
await query("insert into workspaces(id,name,slug,owner_id) values('ws','Example','example','owner')");
await query("insert into workflows(id,name,user_id,workspace_id) values('wf','Example','owner','ws')");
await query("insert into executions(id,workflow_id,workspace_id) values('source','wf','ws')");
const index = "select to_regclass('executions_retry_of_idx')";
const table = "select to_regclass('workspace_billing')";
const customer = "insert into workspace_billing(workspace_id,customer_id) values('ws','fixture')";
const retry = "insert into executions(id,workflow_id,workspace_id,retry_of) values('retry','wf','ws','source')";
assert.equal(await scalar(billing ? index : table), null);
await query(billing ? customer : retry);
await migrate(db, {migrationsFolder});
assert.equal(await scalar(index), "executions_retry_of_idx");
assert.equal(await scalar("select expires_at = timestamp '2031-02-03 04:05:06' and refresh_token_expires_at is null and scope is null from accounts where id='oauth'"), true);
assert.equal(await scalar("select count(impersonated_by)::int from sessions"), 0);
assert.equal(await scalar(table), "workspace_billing");
await query(billing ? retry : customer);
const count = "select count(*)::int from drizzle.__drizzle_migrations";
const applied = await scalar(count);
await migrate(db, {migrationsFolder});
assert.equal(await scalar(count), applied);
assert.equal((await verifyMigrations()).valid, true);
assert.equal(await scalar("select customer_id from workspace_billing where workspace_id='ws'"), "fixture");
assert.equal(await scalar("select retry_of from executions where id='retry'"), "source");
assert.equal(await scalar("select count(*)::int from executions"), 2);
await assert.rejects(query(retry.replace("'retry'", "'another'")), e => e.cause?.constraint === "executions_retry_of_idx");
console.log("PASS migration and replay from", entries[5].tag, "with preserved data and unique retry");
process.exit(0);
