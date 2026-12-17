import { measure } from "../../utils/timings";
import { DeadlineError, workflowTimeout, positiveSetting } from "./Limits";
import { durableNode } from "./DurableNodes";
import { drainWorker } from "../../utils/drainWorker";
import { ExecutionPauseError } from "../../errors/ExecutionPauseError";
import { claimPause, persistPause, readPause } from "./WaitLifecycle";
import { WaitStateManager } from "./WaitStateManager";
import { carriesData, planDataFlow } from "./DataFlowPlan";
import { trace } from "../../utils/diagnostics";
import { workflows } from "../../db/schema/workflows";
import { authorizedWorkflow, canRunInWorkspace, workflowScope } from "./ExecutionAccess";
import { EXECUTION_QUEUE_NAME, redisConnection, workerConcurrency } from "../../config/execution";
/**
 * ExecutionWorker - BullMQ worker for processing workflow execution jobs
 *
 * Processes jobs from the execution queue and executes workflow nodes.
 * Supports horizontal scaling, fault tolerance, and retry with resume.
 *
 * Features:
 * - Configurable concurrency via environment variable
 * - Topological execution order for workflow graphs
 * - State persistence in Redis via ExecutionStateStore
 * - Progress events via ExecutionEventPublisher
 * - Retry resume from last completed node
 *
 * @module services/ExecutionWorker
 */

import { DelayedError, Worker, Job, Queue, ConnectionOptions } from "bullmq";
import { db } from "../../db/client";
import { executions, nodeExecutions } from "../../db/schema/executions";
import { eq, and } from "drizzle-orm";
import { logger } from "../../utils/logger";
import { ExecutionStatus, NodeExecutionStatus } from "../../types/database";
import {
  ExecutionStateStore,
  getExecutionStateStore,
  WorkflowNode,
  WorkflowConnection,
  QueueExecutionContext,
} from "./ExecutionStateStore";
import {
  ExecutionEventPublisher,
  getExecutionEventPublisher,
} from "./ExecutionEventPublisher";
import { ExecutionJobData, getExecutionQueueService } from "./ExecutionQueueService";
import { NodeService } from "../nodes/NodeService";
import {
  buildCredentialsMapping,
  extractCredentialProperties,
} from "../../utils/credentialHelpers";

/**
 * Worker status interface
 */
export interface WorkerStatus {
  /** Whether the worker is currently running */
  isRunning: boolean;
  concurrency: number;
  /** Number of jobs currently being processed */
  activeJobs: number;
  /** Total number of jobs processed since start */
  processedJobs: number;
  /** Total number of failed jobs since start */
  failedJobs: number;
}


/**
 * ExecutionWorker class for processing workflow execution jobs
 *
 * @class ExecutionWorker
 * @example
 * ```typescript
 * const worker = ExecutionWorker.getInstance();
 * await worker.initialize(nodeService);
 * await worker.start();
 *
 * // Get worker status
 * const status = worker.getStatus();
 *
 * // Graceful shutdown
 * await worker.stop();
 * ```
 */
export class ExecutionWorker {
  private static instance: ExecutionWorker;
  private queue: Queue<ExecutionJobData> | null = null;
  private worker: Worker<ExecutionJobData> | null = null;
  private stateStore: ExecutionStateStore;
  private eventPublisher: ExecutionEventPublisher;
  private nodeService: NodeService | null = null;
  private initialized: boolean = false;
  private isRunning: boolean = false;
  private processedJobs: number = 0;
  private failedJobs: number = 0;
  private activeJobs: number = 0;
  private concurrency: number;

  private constructor() {
    this.stateStore = getExecutionStateStore();
    this.eventPublisher = getExecutionEventPublisher();
    this.concurrency = workerConcurrency(process.env.EXECUTION_WORKER_CONCURRENCY);
  }

  /**
   * Get the singleton instance of ExecutionWorker
   *
   * @returns {ExecutionWorker} The singleton instance
   */
  static getInstance(): ExecutionWorker {
    if (!ExecutionWorker.instance) {
      ExecutionWorker.instance = new ExecutionWorker();
    }
    return ExecutionWorker.instance;
  }

  /**
   * Initialize the worker with required services
   *
   * @param {NodeService} nodeService - The node service for executing nodes
   * @returns {Promise<void>}
   */
  async initialize(nodeService: NodeService): Promise<void> {
    if (this.initialized) {
      return;
    }

    try {
      this.nodeService = nodeService;

      // Initialize state store and event publisher
      await this.stateStore.initialize();
      await this.eventPublisher.initialize();

      // Get queue from ExecutionQueueService
      const queueService = getExecutionQueueService();
      await queueService.initialize();
      this.queue = queueService.getQueue();

      if (!this.queue) {
        throw new Error("Failed to get execution queue");
      }

      this.initialized = true;
      logger.info("[ExecutionWorker] Initialized successfully", {
        concurrency: this.concurrency,
      });
    } catch (error) {
      logger.error("[ExecutionWorker] Failed to initialize", { error });
      throw error;
    }
  }

  /**
   * Start processing jobs from the queue
   *
   * @returns {Promise<void>}
   */
  async start(): Promise<void> {
    if (!this.initialized || !this.queue) {
      throw new Error("Worker not initialized. Call initialize() first.");
    }

    if (this.isRunning) {
      logger.warn("[ExecutionWorker] Worker is already running");
      return;
    }

    try {
      const connection: ConnectionOptions = redisConnection();

      // Create BullMQ Worker instance
      this.worker = new Worker<ExecutionJobData>(
        EXECUTION_QUEUE_NAME,
        async (job: Job<ExecutionJobData>, token) => {
          return trace.run({
            requestId: job.data.requestId,
            executionId: job.data.executionId,
            workerId: process.env.HOSTNAME || String(process.pid),
          }, () => this.admit(job, token));
        },
        {
          connection, drainDelay: 1,
          concurrency: this.concurrency,
        }
      );

      // Set up event handlers
      this.worker.on("completed", (job) => {
        logger.info("[ExecutionWorker] Job completed", {
          jobId: job.id,
          executionId: job.data.executionId,
        });
      });

      this.worker.on("failed", (job, err) => {
        logger.error("[ExecutionWorker] Job failed", {
          jobId: job?.id,
          executionId: job?.data?.executionId,
          error: err.message,
        });
      });

      this.worker.on("error", () => logger.error("[ExecutionWorker] Queue connection error"));
      await this.worker.waitUntilReady();
      this.isRunning = true;
      logger.info("[ExecutionWorker] Started processing jobs", {
        concurrency: this.concurrency,
      });
    } catch (error) {
      logger.error("[ExecutionWorker] Failed to start", { error });
      throw error;
    }
  }

  /**
   * Stop processing jobs (graceful shutdown)
   *
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    try {
      if (this.worker) {
        // Close the worker (waits for active jobs to complete)
        await drainWorker(this.worker);
      }

      if (this.queue) {
        // Close the queue
        await this.queue.close();
      }

      this.isRunning = false;
      logger.info("[ExecutionWorker] Stopped", {
        processedJobs: this.processedJobs,
        failedJobs: this.failedJobs,
      });
    } catch (error) {
      logger.error("[ExecutionWorker] Error during shutdown", { error });
      throw error;
    }
  }

  /**
   * Get worker status
   *
   * @returns {WorkerStatus} Current worker status
   */
  getStatus(): WorkerStatus {
    return {
      isRunning: this.isRunning && this.worker?.isRunning() === true && this.stateStore.isReady(),
      concurrency: this.concurrency,
      activeJobs: this.activeJobs,
      processedJobs: this.processedJobs,
      failedJobs: this.failedJobs,
    };
  }


  private leaseClient?: object;
  private readonly workspaceLimit = positiveSetting("EXECUTION_WORKSPACE_CONCURRENCY", 4, 100);

  // Count live BullMQ locks across all replicas. A stalled worker loses its
  // slot with its job lock, even if it dies before the finally block.
  private async admit(job: Job<ExecutionJobData>, token?: string) {
    const workspace = job.data.options?.workspaceId;
    if (!workspace || !job.id || !token) throw new Error("Missing execution lease");
    const queue = this.queue!;
    const redis = await queue.client;
    const slots = queue.toKey("slots:" + workspace);
    const lock = queue.toKey(job.id + ":lock");
    if (this.leaseClient !== redis) {
      redis.defineCommand("claimWorkspace", { numberOfKeys: 2, lua: `
      local leases = redis.call('HGETALL', KEYS[1])
      for i=1,#leases,2 do
        if redis.call('GET', leases[i]) ~= leases[i+1] then
          redis.call('HDEL', KEYS[1], leases[i])
        end
      end
      if redis.call('GET', KEYS[2]) ~= ARGV[1] then return -1 end
      if redis.call('HLEN', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
      redis.call('HSET', KEYS[1], KEYS[2], ARGV[1])
      redis.call('EXPIRE', KEYS[1], 172800)
      return 1` });
      redis.defineCommand("releaseWorkspace", { numberOfKeys: 1, lua: `
        if redis.call('HGET',KEYS[1],ARGV[1]) == ARGV[2] then
          redis.call('HDEL',KEYS[1],ARGV[1])
        end` });
      this.leaseClient = redis;
    }
    const granted = await redis.runCommand("claimWorkspace", [slots, lock, token, this.workspaceLimit]);
    if (granted === -1) throw new Error("Lost execution lease");
    if (!granted) {
      const data = job.data as ExecutionJobData & { deferrals?: number };
      await job.updateData(Object.assign({}, data, { deferrals: (data.deferrals ?? 0) + 1 }));
      await job.moveToDelayed(Date.now() + 200 + Math.floor(Math.random() * 100), token);
      throw new DelayedError();
    }
    try {
      measure("queueWait", Date.now() - job.timestamp);
      return await this.processJob(job);
    } finally {
      await redis.runCommand("releaseWorkspace", [slots, lock, token]).catch(() => logger.warn("Execution lease cleanup deferred"));
    }
  }

  private async processJob(job: Job<ExecutionJobData>): Promise<any> {
    const { executionId, workflowId, singleNodeMode } = {
      ...job.data,
      singleNodeMode: job.data.options?.singleNodeMode || false,
    };

    this.activeJobs++;

    logger.info("[ExecutionWorker] Processing job", {
      jobId: job.id,
      workerId: process.env.HOSTNAME || String(process.pid),
      executionId,
      workflowId,
      singleNodeMode,
      attemptsMade: job.attemptsMade,
    });

    // After losing a lock the first worker may have committed an external
    // effect. Only an unclaimed QUEUED row is safe to start automatically.
    const redelivery = job.id === executionId && job.attemptsStarted > 1 + ((job.data as ExecutionJobData & { deferrals?: number }).deferrals ?? 0);
    let interrupted = false;
    try {
      if (job.name === "preview-node" || job.name === "poll-node") {
        const { preview, nodes, options, userId, triggerData } = job.data;
        const redis = await this.queue!.client;
        const key = "execution:preview:" + executionId;
        const denied = { success: false, error: { message: "Node preview unavailable" } };
        let response: { success: boolean; data?: unknown; error?: { message: string } } = denied;
        try {
          const node = nodes[0];
          const polling = job.name === "poll-node";
          const source = polling && options.workspaceId ? await db.query.workflows.findFirst({
            where: and(eq(workflows.id, workflowId), eq(workflows.active, true),
              workflowScope(userId, options.workspaceId, true)),
            columns: { nodes: true },
          }) : undefined;
          const active = !polling || (Array.isArray(source?.nodes) && source.nodes.some(n =>
            n.id === node?.id && n.type === node.type && !n.disabled));
          if (active && !redelivery && preview && node && !durableNode(node.type) && options.workspaceId &&
              Date.now() < preview.expiresAt && await canRunInWorkspace(userId, options.workspaceId) &&
              await this.nodeService!.canAccessNode(node.type, options.workspaceId)) {
            const result = await this.nodeService!.executeNode(node.type, node.parameters, triggerData,
              preview.credentials, executionId, userId, {
                workspaceId: options.workspaceId, nodeId: node.id,
                timeout: Math.max(1, preview.expiresAt - Date.now()),
                isCancelled: () => Date.now() >= preview.expiresAt,
              }, polling ? workflowId : undefined);
            if (result.success && await canRunInWorkspace(userId, options.workspaceId)) {
              response = { success: true, data: result.data };
            }
          }
        } catch {
          logger.warn("Node preview failed", { executionId });
        }
        await redis.set(key, JSON.stringify(response), { EX: 45 });
        return { success: response.success };
      }
      if (job.data.resumeWaitId) {
        const pause = await readPause(job.data.resumeWaitId).catch(async error => {
          if (redelivery) interrupted = true;
          throw error;
        });
        if (!pause) {
          if (redelivery) {
            const running = await db.query.executions.findFirst({
              where: and(eq(executions.id, executionId), eq(executions.status, ExecutionStatus.RUNNING)),
              columns: { id: true },
            });
            if (running) { interrupted = true; throw new Error("Worker interrupted"); }
          }
          return { skipped: true };
        }
        if (!pause.snapshot.queued || pause.run.id !== executionId || pause.run.workflowId !== workflowId ||
            pause.userId !== job.data.userId || pause.workspaceId !== job.data.options.workspaceId ||
            pause.wait.nodeId !== job.data.lastCompletedNodeId) throw new Error("Invalid wait context");
        const output = await claimPause(pause);
        if (!output) return { skipped: true };
        const restored = WaitStateManager.restoreContextFromState(pause.state);
        restored.nodeOutputs.set(pause.wait.nodeId, output);
        const context: QueueExecutionContext = {
          executionId, workflowId, userId: pause.userId, workspaceId: pause.workspaceId,
          nodes: pause.snapshot.nodes, connections: pause.snapshot.connections, triggerNodeId: pause.snapshot.triggerNodeId,
          triggerData: pause.run.triggerData, status: "running", startTime: Date.now(),
          singleNodeMode: false, saveToDatabase: true, nodeIdToName: Object.fromEntries(restored.nodeIdToName),
        };
        await this.stateStore.createState(executionId, context);
        for (const [id, data] of restored.nodeOutputs) await this.stateStore.setNodeOutput(executionId, id, data);
        const running = await db.query.executions.findFirst({
          where: and(eq(executions.id, executionId), eq(executions.status, ExecutionStatus.RUNNING)), columns: { id: true },
        });
        if (!running) {
          await this.stateStore.updateStatus(executionId, "cancelled");
          return { skipped: true };
        }
        return await this.executeWorkflow({ ...job.data, nodes: context.nodes, connections: context.connections }, context);
      }

      // Load execution state from Redis
      const context = await this.stateStore.getState(executionId);

      if (!context) {
        throw new Error(`Execution state not found for ${executionId}`);
      }

      if (context.status === "cancelled") return { cancelled: true };
      const workspaceId = job.data.options?.workspaceId;
      if (!workspaceId || context.workspaceId !== workspaceId || context.workflowId !== workflowId ||
          context.executionId !== executionId || context.userId !== job.data.userId ||
          context.saveToDatabase !== job.data.options.saveToDatabase ||
          context.triggerNodeId !== job.data.triggerNodeId || context.singleNodeMode !== singleNodeMode) {
        throw new Error("Execution context does not match the queued job");
      }
      if (context.saveToDatabase) {
        const claimed = await db.update(executions)
          .set({ status: ExecutionStatus.RUNNING, updatedAt: new Date() })
          .where(and(eq(executions.id, executionId), eq(executions.workspaceId, workspaceId),
            eq(executions.workflowId, workflowId), eq(executions.status, ExecutionStatus.QUEUED)))
          .returning({ id: executions.id });
        if (!claimed.length) {
          if (!redelivery) return { skipped: true };
          const running = await db.query.executions.findFirst({
            where: and(eq(executions.id, executionId), eq(executions.workspaceId, workspaceId),
              eq(executions.workflowId, workflowId), eq(executions.status, ExecutionStatus.RUNNING)),
            columns: { id: true },
          });
          if (!running) return { skipped: true };
          interrupted = true;
        }
      } else if (redelivery && context.status !== "pending") {
        if (context.status === "completed" || context.status === "failed") return { skipped: true };
        interrupted = true;
      }
      if (interrupted) throw new Error("Worker interrupted");
      if (!await authorizedWorkflow(workflowId, context.userId, true, workspaceId)) {
        throw new Error("Workflow execution access revoked");
      }
      await this.stateStore.updateStatus(executionId, "running");

      context.startTime = Date.now();
      // Handle single node mode
      if (singleNodeMode) {
        return await this.executeSingleNode(job.data, context);
      }

      // Execute full workflow
      return await this.executeWorkflow(job.data, context);
    } catch (error: any) {
      if (ExecutionPauseError.isExecutionPauseError(error)) return { paused: true };
      if (error instanceof DeadlineError) interrupted = true;
      this.failedJobs++;
      const failure = new Error(error instanceof DeadlineError
        ? "Execution deadline exceeded. Verify external changes before starting a new run."
        : interrupted
        ? "Worker interrupted. Provider outcome unknown. Verify external changes before starting a new run."
        : error?.message === "Workflow execution access revoked"
        ? "Workflow execution access revoked" : "Workflow execution failed");

      logger.error("[ExecutionWorker] Job failed", {
        jobId: job.id,
        executionId,
        error: failure.message,
        attemptsMade: job.attemptsMade,
      });

      // Record failure
      await this.handleExecutionFailure(executionId, failure, job.data, interrupted);

      throw failure;
    } finally {
      this.nodeService?.clearExecutionState(executionId);
      this.activeJobs--;
      this.processedJobs++;
    }
  }

  /**
   * Execute a full workflow
   *
   * @private
   * @param {ExecutionJobData} jobData - The job data
   * @param {QueueExecutionContext} context - The execution context
   * @returns {Promise<any>} The execution result
   */
  private async executeWorkflow(
    jobData: ExecutionJobData,
    context: QueueExecutionContext
  ): Promise<any> {
    const { executionId, triggerNodeId, nodes, connections, lastCompletedNodeId } =
      jobData;

    const startTime = Date.now();

    {
      // Build execution graph
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));
      const plan = planDataFlow(nodes, connections, triggerNodeId);
      const executionOrder = plan.order;

      logger.info("[ExecutionWorker] Execution order determined", {
        executionId,
        executionOrder,
        totalNodes: nodes.length,
      });

      // Load existing node outputs if resuming from retry
      const nodeOutputs = await this.stateStore.getAllNodeOutputs(executionId);

      // Determine starting point for execution
      let startIndex = 0;
      if (lastCompletedNodeId) {
        const lastIndex = executionOrder.indexOf(lastCompletedNodeId);
        if (lastIndex >= 0) {
          startIndex = lastIndex + 1;
          logger.info("[ExecutionWorker] Resuming from last completed node", {
            executionId,
            lastCompletedNodeId,
            startIndex,
          });
        }
      }

      // Execute nodes in topological order
      let first = true;
      for (const nodeId of plan.sequence(nodeOutputs, startIndex)) {
        if (await this.stateStore.getStatus(executionId) !== "running") return { skipped: true };
        if ((!first || lastCompletedNodeId) && !await authorizedWorkflow(context.workflowId, context.userId, true, context.workspaceId || undefined)) {
          throw new Error("Workflow execution access revoked");
        }
        first = false;
        const node = nodeMap.get(nodeId);

        if (!node) {
          logger.warn("[ExecutionWorker] Node not found in map", {
            executionId,
            nodeId,
          });
          continue;
        }

        // Skip disabled nodes
        if (node.disabled) {
          logger.info("[ExecutionWorker] Skipping disabled node", {
            executionId,
            nodeId,
            nodeName: node.name,
          });
          continue;
        }

        // Check if node is a service node (no inputs)
        const isServiceNode = await this.isServiceNode(node.type, context.workspaceId ?? undefined);
        if (isServiceNode) {
          logger.info("[ExecutionWorker] Skipping service node", {
            executionId,
            nodeId,
            nodeType: node.type,
          });
          continue;
        }

        if (!plan.active(nodeId, nodeOutputs)) continue;

        await this.executeNode(
          executionId,
          node,
          context,
          nodeOutputs,
          connections
        );
      }

      // Complete execution
      const duration = Date.now() - startTime;
      await this.handleExecutionComplete(executionId, duration, context);

      return { success: true, duration };
    }
  }

  /**
   * Check if a node is a service node (has no inputs)
   *
   * @private
   * @param {string} nodeType - The node type identifier
   * @returns {Promise<boolean>} True if service node
   */
  private async isServiceNode(nodeType: string, workspaceId?: string): Promise<boolean> {
    if (!this.nodeService) {
      return false;
    }

    try {
      const nodeTypeInfo = await this.nodeService.executionDefinition(nodeType, workspaceId);

      if (!nodeTypeInfo) {
        return false;
      }

      // Trigger nodes should not be treated as service nodes
      if ((nodeTypeInfo as any).executionCapability === "trigger") {
        return false;
      }

      // Service nodes have no inputs
      return Array.isArray(nodeTypeInfo.inputs) && nodeTypeInfo.inputs.length === 0;
    } catch (error) {
      logger.error("[ExecutionWorker] Failed to check if node is service node", {
        nodeType,
        error,
      });
      return false;
    }
  }

  /**
   * Execute a single node
   *
   * @private
   * @param {string} executionId - The execution ID
   * @param {WorkflowNode} node - The node to execute
   * @param {QueueExecutionContext} context - Execution context
   * @param {Map<string, any>} nodeOutputs - Node outputs map
   * @param {WorkflowConnection[]} connections - Workflow connections
   * @returns {Promise<void>}
   */
  private async executeNode(
    executionId: string,
    node: WorkflowNode,
    context: QueueExecutionContext,
    nodeOutputs: Map<string, any>,
    connections: WorkflowConnection[]
  ): Promise<void> {
    if (!this.nodeService) {
      throw new Error("NodeService not initialized");
    }

    const nodeId = node.id;
    const startTime = Date.now();

    logger.info("[ExecutionWorker] Executing node", {
      executionId,
      nodeId,
      nodeName: node.name,
      nodeType: node.type,
    });

    // Update current node in state
    await this.stateStore.updateCurrentNode(executionId, nodeId);

    // Publish node started event
    await this.eventPublisher.publishNodeStarted(
      executionId,
      nodeId,
      node.name,
      node.type
    );

    // Create node execution record if saving to database
    let nodeExecution: any = null;
    if (context.saveToDatabase) {
      const result = await db
        .insert(nodeExecutions)
        .values({
          nodeId,
          executionId,
          status: NodeExecutionStatus.RUNNING,
          startedAt: new Date(),
        })
        .returning();
      nodeExecution = result[0];
    }

    // A job can be cancelled while a DB insert, a credential lookup or an
    // external call is in flight. Prevent late results and downstream effects.
    const cancelled = async () => {
      const current = await this.stateStore.getStatus(executionId);
      if (current === "failed" || current === "completed") return true;
      if (current !== "cancelled") return false;
      if (nodeExecution) {
        await db.update(nodeExecutions)
          .set({ status: NodeExecutionStatus.CANCELLED, finishedAt: new Date() })
          .where(and(eq(nodeExecutions.id, nodeExecution.id), eq(nodeExecutions.status, NodeExecutionStatus.RUNNING)));
      }
      return true;
    };
    try {
      // Get input data from connected nodes
      const inputData = await this.getNodeInputData(
        nodeId,
        connections,
        nodeOutputs,
        context
      );

      // Build credentials mapping
      const credentialsMapping = await this.buildNodeCredentialsMapping(
        node,
        context.userId, context.workspaceId ?? undefined
      );

      // Convert nodeIdToName to Map for NodeService
      const nodeIdToNameMap = new Map(Object.entries(context.nodeIdToName));

      // Execute the node
      if (await cancelled()) return;
      const result = await this.nodeService.executeNode(
        node.type,
        node.parameters,
        inputData,
        credentialsMapping,
        executionId,
        context.userId,
        { workspaceId: context.workspaceId ?? undefined, timeout: workflowTimeout - (Date.now() - context.startTime), nodeId, isCancelled: async () => await this.stateStore.getStatus(executionId) === "cancelled" },
        context.workflowId,
        node.settings,
        nodeOutputs,
        nodeIdToNameMap
      );

      if (await cancelled()) return;
      const duration = Date.now() - startTime;

      if (!result.success && !result.data) {
        throw new Error(result.error?.message || "Node execution failed");
      }

      const stateStarted = performance.now();
      // Store output in Redis
      await this.stateStore.setNodeOutput(executionId, nodeId, result.data);
      nodeOutputs.set(nodeId, result.data);

      // Update last completed node for retry support
      await this.stateStore.updateLastCompletedNode(executionId, nodeId);

      measure("redisState", performance.now() - stateStarted);
      const saveStarted = performance.now();
      if (context.saveToDatabase && nodeExecution) {
        await db
          .update(nodeExecutions)
          .set({
            status: NodeExecutionStatus.SUCCESS,
            outputData: result.data as any,
            finishedAt: new Date(),
          })
          .where(and(eq(nodeExecutions.id, nodeExecution.id), eq(nodeExecutions.status, NodeExecutionStatus.RUNNING)));
      }

      measure("persistence", performance.now() - saveStarted);
      // Find active connections for this node
      const activeConnections = this.getActiveConnections(
        nodeId,
        connections,
        result.data
      );

      const publishStarted = performance.now();
      await this.eventPublisher.publishNodeCompleted(
        executionId,
        nodeId,
        result.data,
        duration,
        activeConnections
      );

      measure("publish", performance.now() - publishStarted);
      logger.info("[ExecutionWorker] Node completed", {
        executionId,
        nodeId,
        nodeName: node.name,
        duration,
      });
    } catch (error: any) {


      if (await cancelled()) return;
      if (durableNode(node.type) && nodeExecution && ExecutionPauseError.isExecutionPauseError(error)) {
        await WaitStateManager.saveExecutionState({
          waitId: error.waitId, executionId, pausedAtNodeId: nodeId,
          context: {
            nodeOutputs, nodeIdToName: new Map(Object.entries(context.nodeIdToName)), executionPath: [],
            triggerData: context.triggerData, triggerNodeId: context.triggerNodeId,
            executionOptions: { saveToDatabase: true, saveData: true, saveProgress: true },
            startTime: context.startTime,
          },
        });
        if (await persistPause(executionId, nodeExecution.id, error.waitId,
          error.outputData ? { main: [{ json: error.outputData }] } : null)) {
          await this.stateStore.updateStatus(executionId, "paused");
        }
        throw error;
      }
      logger.error("[ExecutionWorker] Node failed", {
        executionId,
        nodeId,
        error: "Node execution failed",
      });

      // Update node execution record
      if (context.saveToDatabase && nodeExecution) {
        await db
          .update(nodeExecutions)
          .set({
            status: NodeExecutionStatus.ERROR,
            error: {
              message: "Node execution failed",
            },
            finishedAt: new Date(),
          })
          .where(and(eq(nodeExecutions.id, nodeExecution.id), eq(nodeExecutions.status, NodeExecutionStatus.RUNNING)));
      }

      // Publish node failed event
      await this.eventPublisher.publishNodeFailed(executionId, nodeId, new Error("Node execution failed"));

      throw error;
    }
  }

  /**
   * Get input data for a node from upstream nodes
   *
   * @private
   * @param {string} nodeId - The node ID
   * @param {WorkflowConnection[]} connections - Workflow connections
   * @param {Map<string, any>} nodeOutputs - Node outputs
   * @param {QueueExecutionContext} context - Execution context
   * @returns {Promise<any>} Input data for the node
   */
  private async getNodeInputData(
    nodeId: string,
    connections: WorkflowConnection[],
    nodeOutputs: Map<string, any>,
    context: QueueExecutionContext
  ): Promise<any> {
    const incomingConnections = connections.filter(
      (conn) => conn.targetNodeId === nodeId
    );

    // If no incoming connections, use trigger data
    if (incomingConnections.length === 0) {
      return context.triggerData
        ? { main: [[{ json: context.triggerData }]] }
        : { main: [[]] };
    }

    // Group connections by target input name
    const connectionsByInput = new Map<string, WorkflowConnection[]>();

    for (const connection of incomingConnections) {
      const targetInput = connection.targetInput || "main";
      if (!connectionsByInput.has(targetInput)) {
        connectionsByInput.set(targetInput, []);
      }
      connectionsByInput.get(targetInput)!.push(connection);
    }

    const inputData: any = {};

    // Process each named input
    for (const [inputName, conns] of connectionsByInput.entries()) {
      const isServiceInput = inputName !== "main" && inputName !== "done";

      if (isServiceInput && conns.length > 0) {
        // Service inputs - store node references
        const serviceNodes: any[] = [];

        for (const connection of conns) {
          const sourceNode = context.nodes.find(
            (n) => n.id === connection.sourceNodeId
          );
          if (sourceNode) {
            serviceNodes.push({
              id: sourceNode.id,
              type: sourceNode.type,
              nodeId: connection.sourceNodeId,
              parameters: sourceNode.parameters || {},
              credentials: sourceNode.credentials || {},
            });
          }
        }

        inputData[inputName] = serviceNodes;
      } else {
        // Regular data input
        const inputsPerConnection: any[][] = [];

        for (const connection of conns) {
          const sourceOutput = nodeOutputs.get(connection.sourceNodeId);
          const connectionData: any[] = [];

          if (sourceOutput) {
            const outputBranch = connection.sourceOutput || "main";

            if (sourceOutput.branches) {
              const branchData = sourceOutput.branches[outputBranch];
              if (Array.isArray(branchData) && branchData.length > 0) {
                connectionData.push(...branchData);
              }
            } else if (sourceOutput.main) {
              const mainData = sourceOutput.main;
              if (Array.isArray(mainData) && mainData.length > 0) {
                connectionData.push(...mainData);
              }
            }
          }

          inputsPerConnection.push(connectionData);
        }

        if (inputsPerConnection.length > 1) {
          inputData[inputName] = inputsPerConnection;
        } else if (inputsPerConnection.length === 1) {
          inputData[inputName] = [inputsPerConnection[0]];
        } else {
          inputData[inputName] = [[]];
        }
      }
    }

    // Ensure 'main' input exists
    if (!inputData.main) {
      inputData.main = [[]];
    }

    return inputData;
  }

  /**
   * Build credentials mapping for a node
   *
   * @private
   * @param {WorkflowNode} node - The node
   * @param {string} userId - The user ID
   * @returns {Promise<Record<string, string>>} Credentials mapping
   */
  private async buildNodeCredentialsMapping(
    node: WorkflowNode,
    userId: string, workspaceId?: string
  ): Promise<Record<string, string>> {
    if (!this.nodeService) {
      return {};
    }

    let nodeTypeProperties: any[] = [];
    try {
      const nodeTypeInfo = await this.nodeService.executionDefinition(node.type, workspaceId);
      nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
    } catch (error) {
      logger.error("[ExecutionWorker] Failed to get node type definition", {
        error,
      });
    }

    const { mapping, warnings } = await buildCredentialsMapping({
      nodeParameters: node.parameters || {},
      nodeTypeProperties,
      userId,
      legacyCredentials: node.credentials,
      logPrefix: "[ExecutionWorker]",
    });

    if (warnings.length > 0) {
      logger.warn("[ExecutionWorker] Credential mapping warnings", {
        nodeId: node.id,
        warnings,
      });
    }

    return mapping;
  }

  /**
   * Get active connections from a node based on output data
   *
   * @private
   * @param {string} nodeId - The source node ID
   * @param {WorkflowConnection[]} connections - All connections
   * @param {any} outputData - The node's output data
   * @returns {any[]} Active connections
   */
  private getActiveConnections(
    nodeId: string,
    connections: WorkflowConnection[],
    outputData: any
  ): any[] {
    const nodeConnections = connections.filter(
      (conn) => conn.sourceNodeId === nodeId
    );
    const activeConnections: any[] = [];

    for (const conn of nodeConnections) {
      const outputBranch = conn.sourceOutput || "main";
      if (carriesData(outputData, outputBranch)) {
        activeConnections.push({
          id: conn.id,
          sourceNodeId: conn.sourceNodeId,
          targetNodeId: conn.targetNodeId,
          sourceOutput: conn.sourceOutput,
        });
      }
    }

    return activeConnections;
  }


  /**
   * Handle execution completion
   *
   * @private
   * @param {string} executionId - The execution ID
   * @param {number} duration - Total execution duration in ms
   * @param {QueueExecutionContext} context - Execution context
   * @returns {Promise<void>}
   */
  private async handleExecutionComplete(
    executionId: string,
    duration: number,
    context: QueueExecutionContext
  ): Promise<void> {
    logger.info("[ExecutionWorker] Execution completed", {
      executionId,
      duration,
    });

    if (await this.stateStore.getStatus(executionId) === "cancelled") return;
    if (context.saveToDatabase) {
      const changed = await db
        .update(executions)
        .set({
          status: ExecutionStatus.SUCCESS,
          finishedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(executions.id, executionId), eq(executions.status, ExecutionStatus.RUNNING)))
        .returning({ id: executions.id });
      if (!changed.length) return;
    }
    await this.stateStore.updateStatus(executionId, "completed");
    await this.stateStore.setCompletionTTL(executionId);

    // Publish completion event
    await this.eventPublisher.publishExecutionCompleted(executionId, duration);
  }

  /**
   * Handle execution failure
   *
   * @private
   * @param {string} executionId - The execution ID
   * @param {any} error - The error that caused the failure
   * @param {ExecutionJobData} jobData - The job data
   * @returns {Promise<void>}
   */
  private async handleExecutionFailure(
    executionId: string,
    error: any,
    jobData: ExecutionJobData,
    interrupted = false
  ): Promise<void> {
    logger.error("[ExecutionWorker] Execution failed", {
      executionId,
      error: error?.message,
    });

    if (await this.stateStore.getStatus(executionId) === "cancelled") return;
    if (jobData.options?.saveToDatabase !== false) {
      const changed = await db.transaction(async tx => {
        const finishedAt = new Date();
        const details = {
          message: error.message, timestamp: finishedAt,
          ...(interrupted ? { code: "OUTCOME_UNKNOWN" } : {}),
        };
        const rows = await tx.update(executions)
          .set({ status: ExecutionStatus.ERROR, finishedAt, updatedAt: finishedAt, error: details })
          .where(and(eq(executions.id, executionId), eq(executions.status, ExecutionStatus.RUNNING)))
          .returning({ id: executions.id });
        if (rows.length) {
          await tx.update(nodeExecutions)
            .set({ status: NodeExecutionStatus.ERROR, finishedAt, error: details })
            .where(and(eq(nodeExecutions.executionId, executionId), eq(nodeExecutions.status, NodeExecutionStatus.RUNNING)));
        }
        return rows;
      });
      if (!changed.length) return;
    }
    await this.stateStore.updateStatus(executionId, "failed");
    await this.stateStore.setCompletionTTL(executionId);

    // Publish failure event
    await this.eventPublisher.publishExecutionFailed(executionId, error);
  }

  /**
   * Execute a single node (for testing purposes)
   *
   * @private
   * @param {ExecutionJobData} jobData - The job data
   * @param {QueueExecutionContext} context - Execution context
   * @returns {Promise<any>} The node execution result
   */
  private async executeSingleNode(
    jobData: ExecutionJobData,
    context: QueueExecutionContext
  ): Promise<any> {
    if (!this.nodeService) {
      throw new Error("NodeService not initialized");
    }

    const { executionId, triggerNodeId, nodes } = jobData;
    const startTime = Date.now();

    // Find the target node
    const targetNode = nodes.find((n) => n.id === triggerNodeId);
    if (!targetNode) {
      throw new Error(`Node not found: ${triggerNodeId}`);
    }

    logger.info("[ExecutionWorker] Executing single node", {
      executionId,
      nodeId: triggerNodeId,
      nodeName: targetNode.name,
      nodeType: targetNode.type,
    });

    // Publish node started event
    await this.eventPublisher.publishNodeStarted(
      executionId,
      triggerNodeId,
      targetNode.name,
      targetNode.type
    );

    try {
      // Build credentials mapping
      const credentialsMapping = await this.buildNodeCredentialsMapping(
        targetNode,
        context.userId, context.workspaceId ?? undefined
      );

      // Prepare input data from trigger data
      const inputData = Array.isArray(context.triggerData?.main)
        ? context.triggerData
        : { main: [[{ json: context.triggerData ?? {} }]] };

      // Convert nodeIdToName to Map
      const nodeIdToNameMap = new Map(Object.entries(context.nodeIdToName));

      // Execute the node
      const result = await this.nodeService.executeNode(
        targetNode.type,
        targetNode.parameters,
        inputData,
        credentialsMapping,
        executionId,
        context.userId,
        { workspaceId: context.workspaceId ?? undefined, timeout: workflowTimeout - (Date.now() - context.startTime), nodeId: triggerNodeId, isCancelled: async () => await this.stateStore.getStatus(executionId) === "cancelled" },
        context.workflowId,
        targetNode.settings,
        new Map(),
        nodeIdToNameMap
      );
      if (await this.stateStore.getStatus(executionId) === "cancelled") return;

      const duration = Date.now() - startTime;

      if (!result.success && !result.data) {
        throw new Error(result.error?.message || "Node execution failed");
      }

      // Store output in Redis
      await this.stateStore.setNodeOutput(executionId, triggerNodeId, result.data);

      // Publish node completed event
      await this.eventPublisher.publishNodeCompleted(
        executionId,
        triggerNodeId,
        result.data,
        duration,
        []
      );

      // Complete execution
      await this.handleExecutionComplete(executionId, duration, context);

      return {
        success: true,
        data: result.data,
        duration,
      };
    } catch (error: any) {
      // Publish node failed event
      await this.eventPublisher.publishNodeFailed(executionId, triggerNodeId, new Error("Node execution failed"));

      throw error;
    }
  }
}

// Export singleton instance getter
export const getExecutionWorker = (): ExecutionWorker => {
  return ExecutionWorker.getInstance();
};
