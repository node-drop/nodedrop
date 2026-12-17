import type { NextFunction, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db/client";
import type { WorkspaceRequest } from "../middleware/workspace";
import { logger } from "../utils/logger";

// No raw URLs, request/response data, provider values or user-supplied descriptions.
// Keep the workspace ID after deletion so a deleted workspace can still be investigated.
export async function audit(workspaceId: string, actorId: string, action: string, resourceId?: string) {
  await db.execute(sql`INSERT INTO workspace_audit (workspace_id, actor_id, action, resource_id)
    VALUES (${workspaceId}, ${actorId}, ${action}, ${resourceId ?? null})`);
}

export async function auditAccount(actorId: string, userId: string, action: "revoke" | "deactivate" | "reactivate") {
  await db.execute(sql`INSERT INTO workspace_audit (workspace_id, actor_id, action, resource_id)
    SELECT workspace_id, ${actorId}, ${"account." + action}, user_id
    FROM workspace_members WHERE user_id = ${userId}`);
}

export async function expireAudit() {
  await db.execute(sql`DELETE FROM workspace_audit WHERE id IN
    (SELECT id FROM workspace_audit WHERE created_at < now() - interval '90 days'
      ORDER BY created_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`);
}

export async function recentAudit(workspaceId: string) {
  return (await db.execute(sql`SELECT id, actor_id, action, resource_id, created_at
    FROM workspace_audit WHERE workspace_id = ${workspaceId}
    AND created_at >= now() - interval '90 days' ORDER BY id DESC LIMIT 100`)).rows;
}

const groups = new Set(["workflows", "credentials", "variables", "backup", "executions", "nodes",
  "execution-control", "execution-recovery", "execution-resume", "flow-execution", "triggers", "teams", "git", "oauth"]);

// Called after membership validation. Use the matched route template, never the request path.
export function auditRequest(req: WorkspaceRequest, res: Response, next: NextFunction) {
  const group = req.originalUrl.split(/[/?]/)[2]?.toLowerCase();
  if (groups.has(group) && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const actor = req.user!.id;
    const workspace = req.workspace!.workspaceId;
    res.once("finish", () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      const pattern = typeof req.route?.path === "string" ? req.route.path : "/";
      const id = req.params?.id ?? req.params?.workflowId ?? req.params?.executionId;
      void audit(workspace, actor, group + "." + req.method + " " + pattern, id)
        .catch(() => logger.error("Workspace audit write failed"));
    });
  }
  next();
}
