import type { WorkflowConnection, WorkflowNode } from "./ExecutionStateStore";

export const RUN_SNAPSHOT_VERSION = "execution-v1";
export class DuplicateRetryError extends Error {
  constructor() {
    super("A retry already exists for this execution");
  }
}

interface RunSnapshot {
  nodes: WorkflowNode[];
  connections: WorkflowConnection[];
  triggerNodeId: string;
  queued: boolean;
}

export function isRunSnapshot(value: unknown): value is RunSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<RunSnapshot>;
  return typeof snapshot.queued === "boolean" &&
    typeof snapshot.triggerNodeId === "string" &&
    Array.isArray(snapshot.nodes) && Array.isArray(snapshot.connections) &&
    snapshot.nodes.every(node => typeof node?.id === "string" && typeof node?.type === "string") &&
    snapshot.nodes.some(node => node.id === snapshot.triggerNodeId) &&
    snapshot.connections.every(edge =>
      typeof edge?.sourceNodeId === "string" && typeof edge.targetNodeId === "string");
}
