import { durableNode } from "./DurableNodes";
import { and, eq, inArray } from "drizzle-orm";
import type { StoredExecutionState } from "../../db/schema/scheduled-waits";
import { db } from "../../db/client";
import { executions, nodeExecutions, scheduledWaits, workflows } from "../../db/schema";
import { workflowScope } from "./ExecutionAccess";
import { isRunSnapshot, RUN_SNAPSHOT_VERSION } from "./RunSnapshot";
import { WaitStateManager } from "./WaitStateManager";

// Lock the execution first in every transition. A late timer, duplicate
// callback or stale process cannot change a terminal execution.
export async function persistPause(executionId: string, nodeRecord: string, waitId: string, output: unknown) {
  return db.transaction(async tx => {
    const changed = await tx.update(executions)
      .set({ status: "PAUSED", pausedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(executions.id, executionId), eq(executions.status, "RUNNING")))
      .returning({ id: executions.id });
    if (!changed.length) {
      await tx.update(scheduledWaits).set({ status: "cancelled", cancelledAt: new Date() })
        .where(and(eq(scheduledWaits.id, waitId), eq(scheduledWaits.executionId, executionId),
          eq(scheduledWaits.status, "pending")));
      return false;
    }
    const paused = await tx.update(nodeExecutions).set({ status: "PAUSED", outputData: output })
      .where(and(eq(nodeExecutions.id, nodeRecord), eq(nodeExecutions.executionId, executionId),
        eq(nodeExecutions.status, "RUNNING"))).returning({ id: nodeExecutions.id });
    if (!paused.length) throw new Error("Missing wait node execution");
    return true;
  });
}

export async function stopPausedRun(executionId: string, reason?: string, waitId?: string) {
  return db.transaction(async tx => {
    const at = new Date();
    const status = reason ? "ERROR" : "CANCELLED";
    const error = reason ? { message: reason } : null;
    const matches = waitId ? inArray(executions.id, tx.select({ id: scheduledWaits.executionId })
      .from(scheduledWaits).where(and(eq(scheduledWaits.id, waitId), eq(scheduledWaits.status, "pending")))) : undefined;
    const changed = await tx.update(executions)
      .set({ status, error, finishedAt: at, updatedAt: at, cancelledAt: reason ? null : at })
      .where(and(eq(executions.id, executionId), eq(executions.status, "PAUSED"), matches))
      .returning({ id: executions.id });
    if (!changed.length) return false;
    await tx.update(scheduledWaits).set({ status: reason ? "expired" : "cancelled", cancelledAt: at })
      .where(and(eq(scheduledWaits.executionId, executionId), eq(scheduledWaits.status, "pending")));
    await tx.update(nodeExecutions).set({ status, error, finishedAt: at })
      .where(and(eq(nodeExecutions.executionId, executionId), eq(nodeExecutions.status, "PAUSED")));
    return true;
  });
}

function isStoredState(value: unknown): value is StoredExecutionState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<StoredExecutionState>;
  const record = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
  return record(state.nodeOutputs) && record(state.nodeStates) && record(state.nodeIdToName) &&
    record(state.executionOptions) && Array.isArray(state.executionPath) && Number.isFinite(state.startTime);
}

export async function readPause(waitId: string) {
  const [record] = await db.select({ wait: scheduledWaits, run: executions }).from(scheduledWaits)
    .innerJoin(executions, and(eq(executions.id, scheduledWaits.executionId),
      eq(executions.workflowId, scheduledWaits.workflowId)))
    .where(and(eq(scheduledWaits.id, waitId), eq(scheduledWaits.status, "pending")));
  if (!record) return;
  const { wait, run } = record;
  if (run.status === "RUNNING") throw new Error("Wait is still being persisted");
  if (run.status !== "PAUSED") return;
  const snapshot = run.workflowSnapshot;
  if (!wait.userId || !run.workspaceId || !isStoredState(wait.executionState) ||
      run.snapshotVersion !== RUN_SNAPSHOT_VERSION || !isRunSnapshot(snapshot) ||
      !snapshot.nodes.some(n => n.id === wait.nodeId && durableNode(n.type))) {
    await stopPausedRun(run.id, "Wait has no valid execution snapshot", waitId);
    return;
  }
  return { wait, run, snapshot, userId: wait.userId, workspaceId: run.workspaceId, state: wait.executionState };
}

export type Pause = NonNullable<Awaited<ReturnType<typeof readPause>>>;

export async function claimPause(pause: Pause, webhookData?: unknown) {
  const { wait, run, userId, workspaceId } = pause;
  const data = WaitStateManager.createWaitNodeOutput(wait.id, wait.inputData, webhookData);
  if ((wait.webhookOptions as any)?.authConfig?.type === "internal") {
    const {query}=await import("../../nodes/Automation/records")
    const [job]=await query("select kind,status,result from automation_jobs where workspace=$1 and id=$2",[workspaceId,wait.id])
    if (!job || job.status!=="completed" || wait.resumeAt <= new Date()) return
    for(const item of data.main){
      item.json.jobResult=job.result
      item.json.jobId=wait.id
    }
    data.metadata.nodeType=job.kind
  }
  const resumed = await db.transaction(async tx => {
    const now = new Date();
    const changed = await tx.update(executions)
      .set({ status: "RUNNING", resumedAt: now, updatedAt: now })
      .where(and(eq(executions.id, run.id), eq(executions.status, "PAUSED"),
        inArray(executions.workflowId, tx.select({ id: workflows.id }).from(workflows)
          .where(workflowScope(userId, workspaceId, true)))))
      .returning({ id: executions.id });
    if (!changed.length) return false;
    const claimed = await tx.update(scheduledWaits)
      .set({ status: "resumed", resumedAt: now, webhookData: webhookData ?? null })
      .where(and(eq(scheduledWaits.id, wait.id), eq(scheduledWaits.status, "pending")))
      .returning({ id: scheduledWaits.id });
    if (!claimed.length) throw new Error("Wait already processed");
    const updated = await tx.update(nodeExecutions)
      .set({ status: "SUCCESS", outputData: data, finishedAt: now })
      .where(and(eq(nodeExecutions.executionId, run.id), eq(nodeExecutions.nodeId, wait.nodeId),
        eq(nodeExecutions.status, "PAUSED"))).returning({ id: nodeExecutions.id });
    if (updated.length !== 1) throw new Error("Invalid paused node count");
    return true;
  });
  if (resumed) return data;
  await stopPausedRun(run.id, "Workflow execution access revoked", wait.id);
}
