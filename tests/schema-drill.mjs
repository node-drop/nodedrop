// Runs in the candidate's API container against a separate, disposable database.
// No client-side database port, host mounts or production credentials are needed.
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getTableConfig } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { nodeTypes } from "./src/db/schema/nodes";
import { nodePackages } from "./src/db/schema/node-packages";
import { userAiSettings } from "./src/db/schema/ai_settings";

const location = new URL(process.env.DATABASE_URL);
assert.equal(location.hostname, "postgres");
assert.equal(location.pathname, "/node_drop");
location.pathname = "/nd_schema_drill";
process.env.DATABASE_URL = location.href;
const { db } = await import("./src/db/client");
const query = async text => (await db.execute(sql.raw(text))).rows;
const scalar = async text => Object.values((await query(text))[0])[0];
assert.equal(await scalar("select current_database()"), "nd_schema_drill");
assert.equal(await scalar("select to_regclass('users')"), null);
const migrationsFolder = "./src/db/migrations";
const journal = JSON.parse(readFileSync(join(migrationsFolder,"meta/_journal.json")));
const early = mkdtempSync(join(tmpdir(), "nd-journal-"));
const { mkdirSync } = await import("node:fs");
mkdirSync(join(early,"meta"));
journal.entries = journal.entries.slice(0,2);
writeFileSync(join(early,"meta/_journal.json"), JSON.stringify(journal));
for (const entry of journal.entries) {
  const name = entry.tag + ".sql";
  copyFileSync(join(migrationsFolder,name), join(early,name));
}
await query("create extension vector");
await query("create function public.cuid() returns text language sql volatile as $$select 'c'||replace(gen_random_uuid()::text,'-','')$$");
await migrate(db, { migrationsFolder: early });
await query(readFileSync(join(migrationsFolder, "add-node-versioning.sql"), "utf8"));
const manual = readFileSync("./src/scripts/migrate-user-ai-settings.ts","utf8");
const ai = manual.match(/CREATE TABLE IF NOT EXISTS "user_ai_settings"[\s\S]*?\n      \)/);
assert.ok(ai);
await query(ai[0]);
await query("insert into users(id,email,name) values('owner','owner@example.com','Owner')");
await query("insert into user_ai_settings(user_id,model) values('owner','keep-me')");
await query("insert into node_packages(id,name,version,package_path) values('fixture','local','1','/fixture')");
await query("insert into nodes(identifier,name,display_name,description,package_id,node_category) values ('first','same','Fixture','Test','fixture','tool'),('duplicate','same','Fixture','Test',null,null)");
const applied = () => scalar("select count(*)::int from drizzle.__drizzle_migrations");
assert.equal(await applied(),2);
await assert.rejects(migrate(db, {migrationsFolder}), err => /Duplicate node names/.test(err.cause?.message || err.message));
assert.equal(await applied(),2);
assert.equal(await scalar("select count(*)::int from nodes where identifier in ('first','duplicate')"),2);
await query("update nodes set name='resolved' where identifier='duplicate'");
await migrate(db, {migrationsFolder});
await migrate(db, {migrationsFolder});
assert.equal(await applied(), JSON.parse(readFileSync(join(migrationsFolder,"meta/_journal.json"))).entries.length);
assert.equal(await scalar("select model from user_ai_settings where user_id='owner'"),"keep-me");
assert.equal(await scalar("select category from nodes where package_id='fixture'"),"tool");
assert.equal(await scalar("select to_regclass('scheduled_waits')"), "scheduled_waits");
for (const table of [nodeTypes, nodePackages, userAiSettings]) {
  const config = getTableConfig(table);
  const columns = await query("select attname as name,format_type(atttypid,atttypmod) as type,attnotnull as required from pg_attribute where attrelid='"+config.name+"'::regclass and attnum>0 and not attisdropped");
  for (const column of config.columns) {
    const actual = columns.find(c=>c.name === column.name);
    assert.ok(actual, config.name+"."+column.name);
    assert.equal(actual.required, column.notNull, column.name);
    assert.equal(actual.type.replace(" without time zone",""), column.getSQLType(), column.name);
  }
  const indexes = await query("select indexname as name,indexdef as def from pg_indexes where tablename='"+config.name+"'");
  for (const {config: idx} of config.indexes) {
    const match = indexes.find(i=>i.name === idx.name);
    assert.ok(match,idx.name);
    assert.equal(match.def.includes("UNIQUE"),!!idx.unique,idx.name);
    assert.ok(match.def.includes("("+idx.columns.map(c=>c.name).join(", ")+")"),idx.name);
    if (idx.where) assert.match(match.def,/workspace_id IS NULL/);
  }
  const constraints = (await query("select pg_get_constraintdef(oid) as def from pg_constraint where conrelid='"+config.name+"'::regclass")).map(c=>c.def);
  for (const column of config.columns) {
    if (column.isUnique) assert.ok(constraints.includes("UNIQUE ("+column.name+")"));
    if (column.primary) assert.ok(constraints.includes("PRIMARY KEY ("+column.name+")"));
  }
  for(const fk of config.foreignKeys) {
    const ref = fk.reference();
    const target = getTableConfig(ref.foreignTable).name;
    const def = "FOREIGN KEY ("+ref.columns[0].name+") REFERENCES "+target+"("+ref.foreignColumns[0].name+")";
    assert.ok(constraints.some(c=>c.includes(def) && (!fk.onDelete || fk.onDelete==="no action" || c.includes("ON DELETE "+fk.onDelete.toUpperCase()))),def);
  }
  console.log("Schema verified", config.name, config.columns.length, "columns");
}
assert.equal(await scalar("select to_regclass('nodes_embedding_idx')"),"nodes_embedding_idx");
console.log("PASS manual migration compatibility, failed upgrade rollback, repaired replay and catalog checks");
process.exit(0);
