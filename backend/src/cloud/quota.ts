import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/client";
import { workspaces, workspaceMembers } from "../db/schema/workspace";
import { AppError } from "../middleware/errorHandler";

// Charge each admitted run once, including retries. Serialize competing starts
// with an atomic conditional update. Billing changes never reset usage.
export async function reserveCloudRun(id: string | null | undefined, userId: string, client: Pick<typeof db, "update"> = db) {
  if (!id) throw new AppError("Workspace required", 403, "WORKSPACE_REQUIRED");
  const month = sql`date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;
  const used = sql`CASE WHEN ${workspaces.usageResetAt} >= ${month}
    THEN coalesce(${workspaces.currentMonthExecutions}, 0) ELSE 0 END`;
  const rows = await client.update(workspaces).set({
    currentMonthExecutions: sql`${used} + 1`,
    usageResetAt: month,
  }).where(and(
    eq(workspaces.id, id),
    sql`EXISTS (SELECT 1 FROM ${workspaceMembers}
      WHERE ${workspaceMembers.workspaceId} = ${id} AND ${workspaceMembers.userId} = ${userId}
        AND upper(${workspaceMembers.role}) IN ('OWNER','ADMIN','MEMBER'))`,
    sql`(${workspaces.maxExecutionsPerMonth} = -1 OR ${used} < ${workspaces.maxExecutionsPerMonth})`,
  )).returning({ month: workspaces.usageResetAt });
  if (!rows.length) throw new AppError("Workspace access or monthly execution limit reached", 403, "EXECUTION_LIMIT");
  // A queue submission can fail after the database transaction committed.
  // Never subtract a previous month's reservation from the current period.
  const reservedMonth = rows[0].month!;
  return async () => {
    await db.update(workspaces).set({
      currentMonthExecutions: sql`greatest(${workspaces.currentMonthExecutions} - 1, 0)`,
    }).where(and(eq(workspaces.id, id), eq(workspaces.usageResetAt, reservedMonth)));
  };
}
