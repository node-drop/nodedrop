// Runs in the disposable Compose API container, isolated from the active database.
import assert from "node:assert/strict";
import { migrate } from "drizzle-orm/node-postgres/migrator";
const target = new URL(process.env.DATABASE_URL);
assert.equal(target.hostname, "postgres");
assert.equal(target.pathname, "/node_drop");
target.pathname = "/nd_restore_partial";
process.env.DATABASE_URL = target.href;
const { db } = await import("./src/db/client");
const { sql } = await import("drizzle-orm");
assert.equal((await db.execute(sql.raw("select current_database() as db"))).rows[0].db, "nd_restore_partial");
try {
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
  console.log("UPGRADED");
} catch (error) {
  const cause = error.cause ?? error;
  assert.equal(cause.code, "23505");
  assert.ok(cause.message.includes("executions_retry_of_idx"));
  console.log("BLOCKED duplicate parent");
}
process.exit(0);
