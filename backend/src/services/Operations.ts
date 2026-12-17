import { lstat, opendir, rm } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { db } from "../db/client";
import { positiveSetting, workflowTimeout } from "./execution/Limits";
import { smtpSettings } from "./reset-mailer";
import { logger } from "../utils/logger";
import { measure } from "../utils/timings";

const batch = positiveSetting("CLEANUP_BATCH", 100, 1000);

async function cleanup() {
  // Retain unresolved receipts for manual reconciliation. Never silently
  // re-enable a key for a still active workflow.
  await db.execute(sql`DELETE FROM dispatch_receipts WHERE key_hash IN (
    SELECT key_hash FROM dispatch_receipts r WHERE created_at<now()-interval '24 hours'
      AND execution_id IS NOT NULL AND NOT EXISTS (SELECT FROM executions e
        WHERE e.id=r.execution_id AND e.status NOT IN ('SUCCESS','ERROR','CANCELLED','TIMEOUT'))
    ORDER BY created_at LIMIT ${batch} FOR UPDATE SKIP LOCKED)`);
  if (!process.env.EXECUTION_RETENTION_DAYS) return;
  const days = positiveSetting("EXECUTION_RETENTION_DAYS", 30, 3650);
  const cutoff = new Date(Date.now() - days * 86400000);
  await db.transaction(async tx => {
    const rows = await tx.execute(sql`SELECT id FROM executions e WHERE
      status IN ('SUCCESS','ERROR','CANCELLED','TIMEOUT') AND finished_at < ${cutoff}
      AND NOT EXISTS (SELECT FROM scheduled_waits w WHERE w.execution_id=e.id AND w.status='pending')
      ORDER BY finished_at LIMIT ${batch} FOR UPDATE SKIP LOCKED`);
    if (rows.rowCount) {
      const ids = sql.join(rows.rows.map(row => sql`${row.id}`), sql`,`);
      for (const table of ["scheduled_waits", "node_executions", "execution_history", "flow_execution_states"]) {
        await tx.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE execution_id IN (${ids})`);
      }
      await tx.execute(sql`DELETE FROM executions WHERE id IN (${ids})`);
    }
    await tx.execute(sql`DELETE FROM webhook_request_logs WHERE id IN
      (SELECT id FROM webhook_request_logs WHERE timestamp<${cutoff} ORDER BY timestamp LIMIT ${batch} FOR UPDATE SKIP LOCKED)`);
  });
  for (const root of ["temp","temp/extract"]) {
    const stat = await lstat(root).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!stat?.isDirectory()) return;
  }
  const dir = await opendir("temp/extract").catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  let removed = 0;
  if (dir) for await (const entry of dir) {
    if (!entry.isDirectory() || !/^\d{13}$/.test(entry.name)) continue;
    const path = "temp/extract/" + entry.name;
    const stat = await lstat(path);
    if (!stat.isDirectory() || stat.mtimeMs > Date.now() - 86400000) continue;
    await rm(path, { recursive: true, force: true });
    if (++removed >= batch) break;
  }
}

// A missing BullMQ job does not prove that the provider never ran.
async function reconcile() {
  const queue = global.executionQueueService?.getQueue();
  if (!queue || !global.executionQueueService.isConnected()) return;
  const before = new Date(Date.now() - workflowTimeout - 60000);
  const stale = await db.execute(sql`SELECT id,status FROM executions e WHERE
    status IN ('RUNNING','QUEUED') AND updated_at < ${before}
    AND workflow_snapshot->>'queued'='true' AND NOT EXISTS (
      SELECT FROM scheduled_waits w WHERE w.execution_id=e.id AND w.status='pending')
    ORDER BY updated_at LIMIT ${batch}`);
  for (const row of stale.rows) {
    const job = await queue.getJob(String(row.id));
    if (job && !["completed","failed","unknown"].includes(await job.getState())) continue;
    const error = JSON.stringify({ code: "OUTCOME_UNKNOWN", message: "Worker state lost. Verify external changes before starting another run." });
    const updated = await db.execute(sql`WITH closed AS (
      UPDATE executions SET status='ERROR', updated_at=now(), finished_at=now(), error=${error}::json
      WHERE id=${row.id} AND status=${row.status} AND updated_at<${before} RETURNING id
    ), nodes AS (UPDATE node_executions SET status='ERROR', finished_at=now(), error=${error}::json
        WHERE execution_id IN (SELECT id FROM closed) AND status='RUNNING')
      SELECT id FROM closed`);
    if (updated.rowCount) measure("recovered");
  }
}

async function notifyOwners() {
  const mail = smtpSettings(process.env);
  if (!mail) return;
  // Claim a single recent failure per owner and workspace, across API replicas.
  const deliveries = await db.execute(sql`WITH due AS (
    SELECT s.user_id,s.workspace_id,u.email,f.id,f.workflow_id FROM failure_subscriptions s
      JOIN users u ON u.id=s.user_id AND u.active AND NOT coalesce(u.banned,false) AND u.email_verified
      JOIN workspace_members m ON m.workspace_id=s.workspace_id AND m.user_id=s.user_id
      JOIN LATERAL (
        SELECT e.id,e.workflow_id FROM executions e JOIN workflows w ON w.id=e.workflow_id
        WHERE e.workspace_id=s.workspace_id AND w.workspace_id=s.workspace_id AND w.user_id=s.user_id
        AND e.status IN ('ERROR','TIMEOUT') AND e.finished_at>greatest(s.changed_at,s.last_attempt)
        ORDER BY e.finished_at DESC LIMIT 1
      ) f ON true
    WHERE s.enabled AND (s.last_attempt IS NULL OR s.last_attempt<now()-interval '15 minutes')
    ORDER BY s.last_attempt NULLS FIRST LIMIT 10 FOR UPDATE OF s SKIP LOCKED
  ) UPDATE failure_subscriptions s SET last_attempt=now() FROM due
    WHERE s.user_id=due.user_id AND s.workspace_id=due.workspace_id RETURNING due.*`);
  for (const row of deliveries.rows) {
    try {
      const path = "/workflows/" + encodeURIComponent(String(row.workflow_id)) + "/executions/" + encodeURIComponent(String(row.id));
      await mail.transport.sendMail({ from: mail.from, to: { name: "", address: String(row.email) },
        subject: "NodeDrop workflow failed", text: "A workflow you own failed. Sign in to review the execution.\n\n" + mail.origin + path });
      await db.execute(sql`UPDATE failure_subscriptions SET last_success=now()
        WHERE user_id=${row.user_id} AND workspace_id=${row.workspace_id}`);
    } catch {
      measure("deliveryFailure");
      logger.warn("Workflow failure notification delivery unconfirmed");
    }
  }
}

export function startOperations() {
  for (const task of [cleanup, reconcile, notifyOwners]) {
    let busy = false;
    setInterval(async () => {
      if (busy) return;
      busy = true;
      const start = performance.now();
      try { await task(); }
      catch { logger.warn("Operations maintenance failed", { task: task.name }); }
      finally {
        if (task === cleanup) measure("cleanup", performance.now() - start);
        busy = false;
      }
    }, positiveSetting("OPERATIONS_INTERVAL_MS", 60000)).unref();
  }
}
