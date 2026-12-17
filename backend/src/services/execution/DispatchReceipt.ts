import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { AppError } from "../../middleware/errorHandler";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Claim before dispatch. If the process disappears in the acceptance window,
// leave an unresolved receipt instead of risking another external write.
export async function claimDispatch(scope: string[], key: string | undefined, payload: unknown) {
  if (key === undefined) return;
  if (!/^[\x21-\x7e]{1,200}$/.test(key)) throw new AppError("Invalid idempotency key", 400);
  const hash = digest([...scope, key]);
  const body = digest(payload);
  const insert = await db.execute(sql`INSERT INTO dispatch_receipts (key_hash, payload_hash)
    VALUES (${hash},${body}) ON CONFLICT DO NOTHING RETURNING key_hash`);
  if (!insert.rowCount) {
    const [existing] = (await db.execute(sql`SELECT payload_hash, execution_id, accepted_status
      FROM dispatch_receipts WHERE key_hash=${hash}`)).rows;
    if (!existing || existing.payload_hash !== body) throw new AppError("Idempotency key conflict", 409);
    if (!existing.execution_id) throw new AppError("Dispatch pending or uncertain. Check history before retrying.", 409);
    return { previous: { executionId: String(existing.execution_id), status: String(existing.accepted_status) } };
  }
  return {
    async accept(executionId: string, status: string) {
      await db.execute(sql`UPDATE dispatch_receipts SET execution_id=${executionId},
        accepted_status=${status} WHERE key_hash=${hash} AND execution_id IS NULL`);
    },
    async reject() {
      await db.execute(sql`DELETE FROM dispatch_receipts WHERE key_hash=${hash} AND execution_id IS NULL`);
    },
  };
}
