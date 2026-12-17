import { positiveSetting } from "./Limits";
import { durableNode } from "./DurableNodes";
import { trace } from "../../utils/diagnostics";
import { DuplicateRetryError, RUN_SNAPSHOT_VERSION } from "./RunSnapshot";
import { getRedisClient } from "../../config/redis";
import { assertQueueGraph, EXECUTION_QUEUE_NAME, redisConnection } from "../../config/execution";
import { cloud } from "../../cloud/domains";
/**
 * ExecutionQueueService - BullMQ-based job queue for workflow executions
 *
 * Manages workflow execution jobs using BullMQ with Redis backend.
 * Enables horizontal scaling, fault tolerance, and independent worker scaling.
 *
 * Features:
 * - Non-blocking job creation with immediate execution ID return
 * - One automatic attempt per dispatch
 * - Job cancellation and cleanup
 * - Queue statistics and health monitoring
 * - Bounded failed-job retention for manual inspection and replay
 *
 * @module services/ExecutionQueueService
 */

import { Queue, Job, JobsOptions } from "bullmq";
import { v4 as uuidv4 } from "uuid";
import { db } from "../../db/client";
import { executions } from "../../db/schema/executions";
import { eq, and, inArray } from "drizzle-orm";
import { logger } from "../../utils/logger";
import {
  ExecutionStateStore,
  getExecutionStateStore,
  WorkflowNode,
  WorkflowConnection,
  QueueExecutionContext,
} from "./ExecutionStateStore";
import { ExecutionStatus } from "../../types/database";

/**
 * Queue statistics interface
 */
export interface QueueStats {
  /** Number of jobs waiting to be processed */
  waiting: number;
  /** Number of jobs currently being processed */
  active: number;
  /** Number of completed jobs */
  completed: number;
  /** Number of failed jobs */
  failed: number;
  /** Number of delayed jobs */
  delayed: number;
}

/**
 * Parameters for creating an execution job
 */
export interface CreateExecutionParams {
  /** UUID allocated by the server-side trigger manager. */
  triggerExecutionId?: string;
  /** Workflow ID to execute */
  workflowId: string;
  /** User ID who triggered the execution */
  userId: string;
  /** ID of the trigger node */
  triggerNodeId: string;
  /** Data passed from the trigger */
  triggerData: any;
  /** Workflow nodes */
  nodes: WorkflowNode[];
  /** Workflow connections */
  connections: WorkflowConnection[];
  /** Execution options */
  options?: {
    /** Whether to save execution to database */
    saveToDatabase?: boolean;
    /** Workspace ID for multi-tenancy */
    workspaceId?: string | null;
    /** Whether this is a single node execution */
    singleNodeMode?: boolean;
    captureSnapshot?: boolean;
    retryOf?: string;
  };
}

/**
 * Job data stored in BullMQ
 */
export interface ExecutionJobData {
  requestId?: string;
  resumeWaitId?: string;
  preview?: { credentials: Record<string, string>; expiresAt: number };
  /** Unique execution identifier */
  executionId: string;
  /** Workflow ID */
  workflowId: string;
  /** User ID */
  userId: string;
  /** Trigger node ID */
  triggerNodeId: string;
  /** Trigger data */
  triggerData: any;
  /** Workflow nodes */
  nodes: WorkflowNode[];
  /** Workflow connections */
  connections: WorkflowConnection[];
  /** Execution options */
  options: {
    saveToDatabase: boolean;
    workspaceId: string | null;
    singleNodeMode: boolean;
  };
  /** For retry support - last successfully completed node */
  lastCompletedNodeId?: string;
}

/**
 * Default job options for execution queue
 */
const DEFAULT_JOB_OPTIONS: JobsOptions = {
  removeOnComplete: positiveSetting("QUEUE_KEEP_COMPLETED", 100, 10000),
  removeOnFail: positiveSetting("QUEUE_KEEP_FAILED", 50, 10000),
  attempts: 1, // Retry explicitly until provider side effects have idempotency keys.
  backoff: {
    type: "exponential",
    delay: 2000, // Start with 2s, then 4s, then 8s
  },
};

/**
 * ExecutionQueueService class for managing workflow execution jobs
 *
 * @class ExecutionQueueService
 * @example
 * ```typescript
 * const queueService = ExecutionQueueService.getInstance();
 * await queueService.initialize();
 *
 * // Create execution job
 * const executionId = await queueService.createExecutionJob({
 *   workflowId: 'wf-123',
 *   userId: 'user-456',
 *   triggerNodeId: 'trigger-1',
 *   triggerData: { event: 'manual' },
 *   nodes: [...],
 *   connections: [...],
 * });
 *
 * // Get queue stats
 * const stats = await queueService.getQueueStats();
 * ```
 */
export class ExecutionQueueService {
  private static instance: ExecutionQueueService;
  private executionQueue: Queue<ExecutionJobData> | null = null;
  private stateStore: ExecutionStateStore;
  private initialized: boolean = false;

  private constructor() {
    this.stateStore = getExecutionStateStore();
  }

  /**
   * Get the singleton instance of ExecutionQueueService
   *
   * @returns {ExecutionQueueService} The singleton instance
   */
  static getInstance(): ExecutionQueueService {
    if (!ExecutionQueueService.instance) {
      ExecutionQueueService.instance = new ExecutionQueueService();
    }
    return ExecutionQueueService.instance;
  }

  /**
   * Initialize the queue service with Redis connection
   *
   * @returns {Promise<void>}
   * @throws {Error} If Redis connection fails
   */
  async initialize(): Promise<void> {
    if (this.initialized && this.executionQueue) {
      return;
    }

    try {
      // Initialize state store first
      await this.stateStore.initialize();

      // Create BullMQ queue with Redis connection
      this.executionQueue = new Queue<ExecutionJobData>(EXECUTION_QUEUE_NAME, {
        connection: { ...redisConnection(), enableOfflineQueue: false, maxRetriesPerRequest: 1 },
        defaultJobOptions: DEFAULT_JOB_OPTIONS,
      });

      // Set up queue event handlers
      this.setupQueueEventHandlers();
      await this.executionQueue.waitUntilReady();

      this.initialized = true;
      logger.info("[ExecutionQueueService] Initialized successfully");
    } catch (error) {
      logger.error("[ExecutionQueueService] Failed to initialize", { error });
      throw error;
    }
  }

  /**
   * Set up event handlers for queue events
   *
   * @private
   */
  private setupQueueEventHandlers(): void {
    if (!this.executionQueue) return;

    this.executionQueue.on("error", (error) => {
      logger.error("[ExecutionQueueService] Queue error", { error });
    });

    // Note: BullMQ doesn't have 'waiting', 'active', 'completed', 'failed', 'stalled' events on Queue
    // These are handled by QueueEvents or Worker
    // For now, we'll just log errors
  }

  /**
   * Ensure queue is initialized
   *
   * @private
   * @returns {Promise<Queue<ExecutionJobData>>}
   * @throws {Error} If queue is not available
   */
  private async ensureQueue(): Promise<Queue<ExecutionJobData>> {
    if (!this.initialized || !this.executionQueue) {
      await this.initialize();
    }

    if (!this.executionQueue) {
      throw new Error("Execution queue not available");
    }

    return this.executionQueue;
  }


  /**
   * Create a new execution job
   *
   * Creates a database execution record and adds a job to the queue.
   * Returns immediately with the execution ID without waiting for execution.
   *
   * @param {CreateExecutionParams} params - Execution parameters
   * @returns {Promise<string>} The execution ID
   */
  async createExecutionJob(params: CreateExecutionParams): Promise<string> {
    const queue = await this.ensureQueue();

    const {
      workflowId,
      userId,
      triggerNodeId,
      triggerData,
      nodes,
      connections,
      options = {},
    } = params;

    const {
      saveToDatabase = true,
      workspaceId = null,
      singleNodeMode = false,
    } = options;

    assertQueueGraph(nodes, connections, triggerNodeId);
    if (nodes.some(n => durableNode(n.type)) && (!saveToDatabase || singleNodeMode || !options.captureSnapshot)) {
      throw new Error("Wait requires a saved workflow execution");
    }
    let releaseQuota: (() => Promise<void>) | undefined;
    // Generate execution ID
    const executionId = params.triggerExecutionId ?? uuidv4();
    let insertedRun = false;

    try {
      // Resolve the retry uniqueness constraint and reserve quota atomically.
      const insert = async (client: Pick<typeof db, "insert">) => {
        const inserted = await client.insert(executions).values({
          id: executionId,
          workflowId,
          workspaceId,
          status: ExecutionStatus.QUEUED,
          triggerData: triggerData ?? null,
          retryOf: options.retryOf,
          ...(options.captureSnapshot && {
            workflowSnapshot: { nodes, connections, triggerNodeId, queued: true },
            snapshotVersion: RUN_SNAPSHOT_VERSION,
          }),
          startedAt: new Date(),
        }).onConflictDoNothing({ target: executions.retryOf }).returning({ id: executions.id });
        if (!inserted.length) throw new DuplicateRetryError();
      };
      if (cloud) {
        const { reserveCloudRun } = await import("../../cloud/quota");
        releaseQuota = await db.transaction(async tx => {
          if (saveToDatabase) await insert(tx);
          return reserveCloudRun(workspaceId, userId, tx);
        });
      } else if (saveToDatabase) {
        await insert(db);
      }
      insertedRun = saveToDatabase;

      // Build nodeIdToName mapping
      const nodeIdToName: Record<string, string> = {};
      for (const node of nodes) {
        nodeIdToName[node.id] = node.name || node.type;
      }

      // Create execution context in Redis
      const context: QueueExecutionContext = {
        executionId,
        workflowId,
        userId,
        triggerData,
        nodes,
        connections,
        nodeIdToName,
        status: "pending",
        startTime: Date.now(),
        saveToDatabase,
        singleNodeMode,
        workspaceId,
        triggerNodeId,
      };

      await this.stateStore.createState(executionId, context);

      // Create job data
      const jobData: ExecutionJobData = {
        requestId: trace.getStore()?.requestId,
        executionId,
        workflowId,
        userId,
        triggerNodeId,
        triggerData,
        nodes,
        connections,
        options: {
          saveToDatabase,
          workspaceId,
          singleNodeMode,
        },
      };

      // Add job to queue
      await queue.add('execute-workflow', jobData, {
        jobId: executionId,
      });

      logger.info("[ExecutionQueueService] Created execution job", {
        executionId,
        workflowId,
        triggerNodeId,
        singleNodeMode,
      });

      return executionId;
    } catch (error) {
      if (error instanceof DuplicateRetryError) throw error;
      if (releaseQuota) await releaseQuota().catch(() => logger.error("Quota rollback failed", { executionId }));
      // Clean up on failure
      logger.error("[ExecutionQueueService] Failed to create execution job", {
        executionId,
        workflowId,
        error,
      });

      // Try to clean up database record if it was created
      if (insertedRun) {
        try {
          await db.delete(executions).where(eq(executions.id, executionId));
        } catch (cleanupError) {
          logger.error("[ExecutionQueueService] Failed to cleanup execution record", {
            executionId,
            cleanupError,
          });
        }
      }

      // Try to clean up Redis state
      if (saveToDatabase && !insertedRun) throw error;
      try {
        await this.stateStore.deleteState(executionId);
      } catch (cleanupError) {
        logger.error("[ExecutionQueueService] Failed to cleanup Redis state", {
          executionId,
          cleanupError,
        });
      }

      throw error;
    }
  }


  // A palette preview has no saved workflow. Its input and result are
  // short-lived, and the worker independently checks current membership.
  async previewNode(userId: string, workspaceId: string, type: string, parameters: Record<string, unknown>,
    inputData: unknown, credentials: Record<string, string>, poll?: { workflowId: string; nodeId: string }) {
    const queue = await this.ensureQueue();
    const executionId = uuidv4();
    const expiresAt = Date.now() + 30000;
    const nodeId = poll?.nodeId ?? "preview";
    const job = await queue.add(poll ? "poll-node" : "preview-node", {
      executionId, userId, requestId: trace.getStore()?.requestId,
      workflowId: poll?.workflowId ?? "", triggerNodeId: nodeId, triggerData: inputData,
      nodes: [{ id: nodeId, name: type, type, parameters }], connections: [],
      preview: { credentials, expiresAt },
      options: { workspaceId, singleNodeMode: true, saveToDatabase: false },
    }, { jobId: executionId, removeOnComplete: true, removeOnFail: true, attempts: 1 });
    const key = "execution:preview:" + executionId;
    const redis = await queue.client;
    while (Date.now() < expiresAt) {
      const value = await redis.get(key);
      if (value) {
        await redis.del(key);
        return JSON.parse(value) as { success: boolean; data?: unknown; error?: { message: string } };
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    try { await job.remove(); } catch { /* An active worker owns the lock. */ }
    throw new Error("Preview deadline exceeded");
  }

  // Timers are delivered by the scheduler. Only a workflow worker can claim
  // the paused database row and perform the remaining steps.
  async resumeTimer(pause: import("./WaitLifecycle").Pause): Promise<void> {
    const { run, wait, snapshot, workspaceId, userId } = pause;
    const queue = await this.ensureQueue();
    const previous = await queue.getJob(run.id);
    if (previous) {
      if (previous.data.resumeWaitId === wait.id) return;
      if (await previous.getState() !== "completed") throw new Error("Previous execution job still active");
      await previous.remove();
    }
    await queue.add("resume-workflow", {
      executionId: run.id, workflowId: run.workflowId, userId, triggerData: run.triggerData,
      nodes: snapshot.nodes, connections: snapshot.connections, triggerNodeId: snapshot.triggerNodeId,
      lastCompletedNodeId: wait.nodeId, resumeWaitId: wait.id,
      options: { saveToDatabase: true, workspaceId, singleNodeMode: false },
    }, { jobId: run.id });
  }

  /**
   * Cancel an execution
   *
   * Removes the job from the queue if pending, updates the database status,
   * and cleans up Redis state.
   *
   * @param {string} executionId - The execution ID to cancel
   * @returns {Promise<void>}
   */
  async cancelExecution(executionId: string): Promise<void> {
    const queue = await this.ensureQueue();

    try {
      // Try to get the job from the queue
      const job = await queue.getJob(executionId);

      if (!job) throw new Error("Execution is not owned by this queue");
      // Commit the terminal transition before trying to remove a waiting job.
      // A worker racing with removal must see the cancelled record when claiming it.
      if (job.data.options?.saveToDatabase !== false) {
        const cancelled = await db.update(executions)
          .set({
            status: ExecutionStatus.CANCELLED, cancelledAt: new Date(),
            finishedAt: new Date(), updatedAt: new Date(),
          })
          .where(and(eq(executions.id, executionId), inArray(executions.status,
            [ExecutionStatus.QUEUED, ExecutionStatus.RUNNING])))
          .returning({ id: executions.id });
        if (!cancelled.length) throw new Error("Execution already finished");
      }
      await this.stateStore.updateStatus(executionId, "cancelled");
      await this.stateStore.setCompletionTTL(executionId);
      try {
        const state = await job.getState();
        if (state === "waiting" || state === "delayed") await job.remove();
      } catch {
        logger.warn("[ExecutionQueueService] Cancelled job already claimed", { executionId });
      }

      logger.info("[ExecutionQueueService] Cancelled execution", {
        executionId,
      });
    } catch (error) {
      logger.error("[ExecutionQueueService] Failed to cancel execution", {
        executionId,
        error,
      });
      throw error;
    }
  }


  /**
   * Get queue statistics
   *
   * Returns counts of jobs in various states.
   *
   * @returns {Promise<QueueStats>} Queue statistics
   */
  async getQueueStats(): Promise<QueueStats> {
    const queue = await this.ensureQueue();

    try {
      const [waiting, active, completed, failed, delayed] = await Promise.all([
        queue.getWaitingCount(),
        queue.getActiveCount(),
        queue.getCompletedCount(),
        queue.getFailedCount(),
        queue.getDelayedCount(),
      ]);

      const stats: QueueStats = {
        waiting,
        active,
        completed,
        failed,
        delayed,
      };

      logger.debug("[ExecutionQueueService] Queue stats", stats);

      return stats;
    } catch (error) {
      logger.error("[ExecutionQueueService] Failed to get queue stats", { error });
      throw error;
    }
  }


  /**
   * Get a job by execution ID
   *
   * @param {string} executionId - The execution ID
   * @returns {Promise<Job<ExecutionJobData> | null>} The job or null if not found
   */
  async getJob(executionId: string): Promise<Job<ExecutionJobData> | null> {
    const queue = await this.ensureQueue();
    return (await queue.getJob(executionId)) ?? null;
  }

  /**
   * Get failed jobs
   *
   * @param {number} start - Start index
   * @param {number} end - End index
   * @returns {Promise<Job<ExecutionJobData>[]>} Array of failed jobs
   */
  async getFailedJobs(start: number = 0, end: number = 10): Promise<Job<ExecutionJobData>[]> {
    const queue = await this.ensureQueue();
    return queue.getFailed(start, end);
  }

  /**
   * Get waiting jobs
   *
   * @param {number} start - Start index
   * @param {number} end - End index
   * @returns {Promise<Job<ExecutionJobData>[]>} Array of waiting jobs
   */
  async getWaitingJobs(start: number = 0, end: number = 10): Promise<Job<ExecutionJobData>[]> {
    const queue = await this.ensureQueue();
    return queue.getWaiting(start, end);
  }

  /**
   * Get active jobs
   *
   * @param {number} start - Start index
   * @param {number} end - End index
   * @returns {Promise<Job<ExecutionJobData>[]>} Array of active jobs
   */
  async getActiveJobs(start: number = 0, end: number = 10): Promise<Job<ExecutionJobData>[]> {
    const queue = await this.ensureQueue();
    return queue.getActive(start, end);
  }

  /**
   * Check if the queue service is initialized and connected
   *
   * @returns {boolean} True if connected
   */
  isConnected(): boolean {
    return this.initialized && this.executionQueue !== null && this.stateStore.isReady();
  }

  /**
   * Get the underlying queue instance (for worker registration)
   *
   * @returns {Queue<ExecutionJobData> | null} The queue instance
   */
  getQueue(): Queue<ExecutionJobData> | null {
    return this.executionQueue;
  }

  // A worker can disappear without closing its Redis connection cleanly.
  // Expire old heartbeats and report only the count, never host identities.
  async updateWorkerHeartbeat(id: string, running: boolean) {
    const queue = await this.ensureQueue();
    const client = await getRedisClient();
    const key = queue.toKey("dedicated-heartbeats");
    if (!running) return client.zRem(key, id);
    const now = Date.now();
    await client.multi().zRemRangeByScore(key, "-inf", now - 30000)
      .zAdd(key, { score: now, value: id }).expire(key, 60).exec();
  }

  async dedicatedWorkerCount() {
    const queue = await this.ensureQueue();
    return (await getRedisClient()).zCount(queue.toKey("dedicated-heartbeats"), Date.now() - 30000, "+inf");
  }

  /**
   * Shutdown the queue service
   *
   * @returns {Promise<void>}
   */
  async shutdown(): Promise<void> {
    if (this.executionQueue) {
      await this.executionQueue.close();
      this.executionQueue = null;
      this.initialized = false;
      logger.info("[ExecutionQueueService] Shut down");
    }
  }
}

// Export singleton instance getter
export const getExecutionQueueService = (): ExecutionQueueService => {
  return ExecutionQueueService.getInstance();
};
