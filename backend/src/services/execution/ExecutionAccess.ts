import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { workflows } from '../../db/schema/workflows';
import { executions } from '../../db/schema/executions';
import { workspaceMembers } from '../../db/schema/workspace';
import { users } from '../../db/schema/auth';

// Shared by HTTP, sockets and headless workers. Always resolve roles from the DB.
// A workflow belongs to its creator even when several users share the workspace.
export function membershipsFor(userId: string, write = false) {
  return db.select({ id: workspaceMembers.workspaceId })
    .from(workspaceMembers).innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.userId, userId), eq(users.active, true),
      write ? sql`upper(${workspaceMembers.role}) in ('OWNER','ADMIN','MEMBER')`
            : sql`upper(${workspaceMembers.role}) in ('OWNER','ADMIN','MEMBER','VIEWER')`));
}

export function workflowScope(userId: string, workspaceId?: string, write = false) {
  return and(eq(workflows.userId, userId), inArray(workflows.workspaceId, membershipsFor(userId, write)),
    workspaceId ? eq(workflows.workspaceId, workspaceId) : undefined);
}

export function executionScope(userId: string, workspaceId?: string, write = false) {
  return and(
    workspaceId ? eq(executions.workspaceId, workspaceId) : undefined,
    inArray(executions.workflowId, db.select({ id: workflows.id }).from(workflows)
      .where(workflowScope(userId, workspaceId, write))),
  );
}

export async function authorizedWorkflow(workflowId: string, userId: string, write: boolean, workspaceId?: string) {
  if (!workflowId || !userId) return undefined;
  const [record] = await db.select({ id: workflows.id, workspaceId: workflows.workspaceId })
    .from(workflows).where(and(eq(workflows.id, workflowId), workflowScope(userId, workspaceId, write))).limit(1);
  return record;
}

export async function canRunInWorkspace(userId: string, workspaceId: string) {
  const [member] = await db.select({ id: workspaceMembers.id }).from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId),
      eq(users.active, true), sql`upper(${workspaceMembers.role}) in ('OWNER','ADMIN','MEMBER')`)).limit(1);
  return !!member;
}
