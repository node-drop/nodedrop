import { Worker, Job, Queue } from "bullmq";
import { EventEmitter } from "events";
import { db } from "../../config/database";
import { eq, and, count } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  Connection,
  ExecutionStatus,
  Node,
  NodeExecutionStatus,
} from "../../types/database";
import {
  ExecutionContext,
  ExecutionEventData,
  ExecutionGraph,
  ExecutionJobData,
  ExecutionOptions,
  ExecutionProgress,
  ExecutionStats,
  NodeExecutionJob,
  QueueConfig,
  RetryConfig,
} from "../../types/execution.types";
import { NodeInputData, NodeOutputData } from "../../types/node.types";
import { logger } from "../../utils/logger";
import { buildNodeIdToNameMap } from "@nodedrop/utils";
import { buildCredentialsMapping, extractCredentialProperties } from "../../utils/credentialHelpers";
import { NodeService } from "../nodes/NodeService";

export class ExecutionEngine extends EventEmitter {
  private nodeService: NodeService;
  private executionQueue: Queue<ExecutionJobData>;
  private nodeQueue: Queue<NodeExecutionJob>;
  private executionWorker: Worker<ExecutionJobData>;
  private nodeWorker: Worker<NodeExecutionJob>;
  private activeExecutions: Map<string, ExecutionContext>;
  private retryConfig: RetryConfig;

  constructor(
    nodeService: NodeService,
    queueConfig: QueueConfig
  ) {
    super();
    this.nodeService = nodeService;
    this.activeExecutions = new Map();

    // Initialize retry configuration
    this.retryConfig = {
      maxRetries: 3,
      retryDelay: 1000,
      backoffMultiplier: 2,
      maxRetryDelay: 30000,
      retryableErrors: ["TIMEOUT", "NETWORK_ERROR", "RATE_LIMIT"],
    };

    // Initialize Bull queues
    this.executionQueue = new Queue("execution-queue", {
      connection: queueConfig.redis,
      defaultJobOptions: queueConfig.defaultJobOptions,
    });

    this.nodeQueue = new Queue("node-queue", {
      connection: queueConfig.redis,
      defaultJobOptions: queueConfig.defaultJobOptions,
    });

    this.executionWorker = new Worker<ExecutionJobData>("execution-queue",
      job => this.processWorkflowExecution(job), { connection: queueConfig.redis, concurrency: queueConfig.concurrency });
    this.nodeWorker = new Worker<NodeExecutionJob>("node-queue",
      job => this.processNodeExecution(job), { connection: queueConfig.redis, concurrency: 10 });
    this.setupQueueEvents();
  }

  /**
   * Execute a workflow
   */
  async executeWorkflow(
    workflowId: string,
    userId: string,
    triggerData?: any,
    options: ExecutionOptions = {}
  ): Promise<string> {
    try {
      // Get workflow from database
      const workflow = await db.query.workflows.findFirst({
        where: and(
          eq(schema.workflows.id, workflowId),
          eq(schema.workflows.userId, userId)
        ),
      });

      if (!workflow) {
        throw new Error(`Workflow ${workflowId} not found`);
      }

      // Check if workflow is active (unless this is a manual execution)
      if (!workflow.active && !options.manual) {
        throw new Error(`Workflow ${workflowId} is not active`);
      }

      // Log manual execution of inactive workflow
      if (!workflow.active && options.manual) {
        logger.info(
          `Manual execution of inactive workflow ${workflowId} by user ${userId}`
        );
      }

      // Create execution record
      const [execution] = await db
        .insert(schema.executions)
        .values({
          workflowId,
          workspaceId: workflow.workspaceId || undefined, // Denormalized for efficient workspace-level queries
          status: ExecutionStatus.RUNNING,
          startedAt: new Date(),
          triggerData: triggerData || {},
        })
        .returning();

      // Build nodeId -> nodeName mapping for $node["Name"] expression support
      const workflowNodes = Array.isArray(workflow.nodes)
        ? workflow.nodes
        : JSON.parse(workflow.nodes as string);
      const nodeIdToName = buildNodeIdToNameMap(workflowNodes);

      // Create execution context
      const context: ExecutionContext = {
        executionId: execution.id,
        workflowId,
        userId,
        triggerData,
        startedAt: execution.startedAt || new Date(),
        nodeExecutions: new Map(),
        nodeOutputs: new Map(),
        nodeIdToName, // Map nodeId -> nodeName for $node["Name"] support
        cancelled: false,
      };

      this.activeExecutions.set(execution.id, context);

      // Add job to execution queue
      await this.executionQueue.add(
        "execute-workflow",
        {
          executionId: execution.id,
          workflowId,
          userId,
          triggerData,
          retryCount: 0,
        },
        {
          attempts: 1, // Workflow-level retries handled separately
        }
      );

      logger.info(
        `Started execution ${execution.id} for workflow ${workflowId}`
      );

      return execution.id;
    } catch (error) {
      logger.error("Failed to start workflow execution:", error);
      throw error;
    }
  }

  /**
   * Cancel a running execution
   */
  async cancelExecution(executionId: string): Promise<void> {
    try {
      const context = this.activeExecutions.get(executionId);
      if (context) {
        context.cancelled = true;
      }

      // Update execution status in database
      await db
        .update(schema.executions)
        .set({
          status: ExecutionStatus.CANCELLED,
          finishedAt: new Date(),
        })
        .where(eq(schema.executions.id, executionId));

      // Cancel any pending jobs for this execution
      const jobs = await this.nodeQueue.getJobs(["waiting", "active"]);
      for (const job of jobs) {
        if (job.data.executionId === executionId) {
          await job.remove();
        }
      }

      this.activeExecutions.delete(executionId);

      this.emitExecutionEvent({
        executionId,
        type: "cancelled",
        timestamp: new Date(),
      });

      logger.info(`Cancelled execution ${executionId}`);
    } catch (error) {
      logger.error(`Failed to cancel execution ${executionId}:`, error);
      throw error;
    }
  }

  /**
   * Get execution progress
   */
  async getExecutionProgress(
    executionId: string
  ): Promise<ExecutionProgress | null> {
    try {
      const execution = await db.query.executions.findFirst({
        where: eq(schema.executions.id, executionId),
        with: {
          nodeExecutions: true,
          workflow: { columns: { nodes: true } },
        },
      });

      if (!execution) {
        return null;
      }

      const workflowNodes = execution.workflow.nodes as unknown as Node[];
      const totalNodes = workflowNodes.length;
      const completedNodes = execution.nodeExecutions.filter(
        (ne) => ne.status === NodeExecutionStatus.SUCCESS
      ).length;
      const failedNodes = execution.nodeExecutions.filter(
        (ne) => ne.status === NodeExecutionStatus.ERROR
      ).length;
      const runningNode = execution.nodeExecutions.find(
        (ne) => ne.status === NodeExecutionStatus.RUNNING
      );

      return {
        executionId,
        totalNodes,
        completedNodes,
        failedNodes,
        currentNode: runningNode?.nodeId,
        status: execution.status.toLowerCase() as any,
        startedAt: execution.startedAt || new Date(),
        finishedAt: execution.finishedAt || undefined,
        error: execution.error
          ? {
            message: (execution.error as any).message,
            stack: (execution.error as any).stack,
            nodeId: (execution.error as any).nodeId,
            timestamp: new Date((execution.error as any).timestamp),
          }
          : undefined,
      };
    } catch (error) {
      logger.error(
        `Failed to get execution progress for ${executionId}:`,
        error
      );
      return null;
    }
  }

  /**
   * Get execution statistics
   */
  async getExecutionStats(): Promise<ExecutionStats> {
    try {
      const [
        totalResult,
        runningResult,
        completedResult,
        failedResult,
        cancelledResult,
      ] = await Promise.all([
        db.select({ count: count() }).from(schema.executions),
        db
          .select({ count: count() })
          .from(schema.executions)
          .where(eq(schema.executions.status, ExecutionStatus.RUNNING)),
        db
          .select({ count: count() })
          .from(schema.executions)
          .where(eq(schema.executions.status, ExecutionStatus.SUCCESS)),
        db
          .select({ count: count() })
          .from(schema.executions)
          .where(eq(schema.executions.status, ExecutionStatus.ERROR)),
        db
          .select({ count: count() })
          .from(schema.executions)
          .where(eq(schema.executions.status, ExecutionStatus.CANCELLED)),
      ]);

      const totalExecutions = totalResult[0]?.count || 0;
      const runningExecutions = runningResult[0]?.count || 0;
      const completedExecutions = completedResult[0]?.count || 0;
      const failedExecutions = failedResult[0]?.count || 0;
      const cancelledExecutions = cancelledResult[0]?.count || 0;

      const queueSize = await this.executionQueue
        .getWaiting()
        .then((jobs) => jobs.length);

      return {
        totalExecutions,
        runningExecutions,
        completedExecutions,
        failedExecutions,
        cancelledExecutions,
        averageExecutionTime: 0, // TODO: Calculate from actual execution times
        queueSize,
      };
    } catch (error) {
      logger.error("Failed to get execution stats:", error);
      throw error;
    }
  }



  /**
   * Setup queue event handlers
   */
  private setupQueueEvents(): void {
    this.executionWorker.on("completed", (job, _result) => {
      logger.info(`Execution job ${job.id} completed`);
    });

    this.executionWorker.on("failed", (job, err) => {
      logger.error(`Execution job ${job?.id} failed:`, err);
    });

    this.nodeWorker.on("completed", (job, _result) => {
      logger.debug(`Node execution job ${job.id} completed`);
    });

    this.nodeWorker.on("failed", (job, err) => {
      logger.error(`Node execution job ${job?.id} failed:`, err);
    });
  }

  /**
   * Process workflow execution
   */
  private async processWorkflowExecution(
    job: Job<ExecutionJobData>
  ): Promise<void> {
    const { executionId, workflowId, userId, triggerData: _triggerData } = job.data;

    try {
      if (!workflowId) {
        throw new Error("Workflow ID is required");
      }

      const context = this.activeExecutions.get(executionId);
      if (!context) {
        throw new Error(`Execution context not found for ${executionId}`);
      }

      if (context.cancelled) {
        throw new Error(`Execution ${executionId} was cancelled`);
      }

      // Get workflow with nodes and connections
      const workflow = await db.query.workflows.findFirst({
        where: eq(schema.workflows.id, workflowId),
      });

      if (!workflow) {
        throw new Error(`Workflow ${workflowId} not found`);
      }

      // Build execution graph and determine execution order
      const workflowNodes = workflow.nodes as unknown as Node[];
      const workflowConnections =
        workflow.connections as unknown as Connection[];
      const graph = this.buildExecutionGraph(
        workflowNodes,
        workflowConnections
      );

      // Emit execution started event with trigger information
      this.emitExecutionEvent({
        executionId,
        type: "started",
        timestamp: new Date(),
        data: {
          workflowId,
          userId,
          triggerType: this.determineTriggerType(workflowNodes),
          triggerData: context.triggerData,
          nodeCount: workflowNodes.length,
        },
      });

      // Execute nodes in topological order
      await this.executeNodesInOrder(context, graph);

      // Mark execution as completed
      await this.completeExecution(executionId);
    } catch (error) {
      await this.failExecution(executionId, error as Error);
      throw error;
    }
  }

  /**
   * Process individual node execution
   */
  private async processNodeExecution(
    job: Job<NodeExecutionJob>
  ): Promise<NodeOutputData[]> {
    const { nodeId, executionId, inputData, retryCount } = job.data;

    try {
      const context = this.activeExecutions.get(executionId);
      if (!context || context.cancelled) {
        throw new Error(`Execution ${executionId} not found or cancelled`);
      }

      // Get workflow to find the node
      const workflow = await db.query.workflows.findFirst({
        where: eq(schema.workflows.id, context.workflowId),
      });

      if (!workflow) {
        throw new Error(`Workflow ${context.workflowId} not found`);
      }

      const workflowNodes = workflow.nodes as unknown as Node[];
      const node = workflowNodes.find((n) => n.id === nodeId);
      if (!node) {
        throw new Error(`Node ${nodeId} not found in workflow`);
      }

      // Create node execution record
      const [nodeExecution] = await db
        .insert(schema.nodeExecutions)
        .values({
          nodeId,
          executionId,
          status: NodeExecutionStatus.RUNNING,
          startedAt: new Date(),
          inputData,
        })
        .returning();

      context.nodeExecutions.set(nodeId, nodeExecution as any);

      this.emitExecutionEvent({
        executionId,
        type: "node-started",
        nodeId,
        timestamp: new Date(),
      });

      // Emit node-specific event
      this.emitNodeExecutionEvent(executionId, nodeId, "started");

      // Emit progress update
      await this.emitExecutionProgress(executionId);

      // Execute the node securely with enhanced options for manual triggers
      const executionOptions = {
        timeout: 30000, // 30 seconds
        memoryLimit: 128 * 1024 * 1024, // 128MB
        maxOutputSize: 10 * 1024 * 1024, // 10MB
        maxRequestTimeout: 30000,
        maxConcurrentRequests: 5,
      };

      // For trigger nodes, add additional context
      const nodeDef = this.nodeService.getNodeDefinitionSync(node.type);
      if (nodeDef?.triggerType) {
        logger.info(`Executing ${nodeDef.triggerType} trigger node ${nodeId}`, {
          executionId,
          triggerType: nodeDef.triggerType,
          triggerDataSize: JSON.stringify(context.triggerData || {}).length,
          nodeParameters: Object.keys(node.parameters || {}),
        });
      }

      // Build credentials mapping using shared utility
      let credentialsMapping: Record<string, string> = {};
      try {
        const allNodeTypes = await this.nodeService.getNodeTypes();
        const nodeTypeInfo = allNodeTypes.find((nt) => nt.name === node.type);
        const nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
        
        const { mapping } = await buildCredentialsMapping({
          nodeParameters: node.parameters || {},
          nodeTypeProperties,
          userId: context.userId,
          legacyCredentials: (node as any).credentials,
          logPrefix: "[ExecutionEngine]",
        });
        
        credentialsMapping = mapping;
      } catch (error) {
        logger.warn(`Failed to build credentials mapping for node ${nodeId}`, {
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }

      const result = await this.nodeService.executeNode(
        node.type,
        node.parameters,
        inputData,
        credentialsMapping, // Pass credentials mapping
        executionId,
        context.userId, // userId
        { ...executionOptions, nodeId }, // options with nodeId for state management
        context.workflowId, // workflowId
        undefined, // settings
        context.nodeOutputs, // Pass node outputs for $node expression resolution
        context.nodeIdToName // Pass nodeId -> nodeName mapping for $node["Name"] support
      );

      if (!result.success) {
        throw new Error(result.error?.message || "Node execution failed");
      }

      // Update node execution record with real execution data
      const updateData: any = {
        status: NodeExecutionStatus.SUCCESS,
        outputData: result.data as any,
        finishedAt: new Date(),
      };

      // Store additional execution metadata for trigger nodes
      if (nodeDef?.triggerType) {
        updateData.real_output_data = result.data;
        updateData.network_metrics = {
          executionTime:
            new Date().getTime() -
            new Date(nodeExecution.startedAt || new Date()).getTime(),
          triggerType: nodeDef.triggerType,
          triggerDataSize: JSON.stringify(context.triggerData || {}).length,
        };
      }

      await db
        .update(schema.nodeExecutions)
        .set(updateData)
        .where(eq(schema.nodeExecutions.id, nodeExecution.id));

      // Store output data in context
      // Store the full result.data which includes branches for branching nodes
      if (result.data) {
        context.nodeOutputs.set(nodeId, result.data as any);
      }

      this.emitExecutionEvent({
        executionId,
        type: "node-completed",
        nodeId,
        data: result.data,
        timestamp: new Date(),
      });

      // Emit node-specific event
      this.emitNodeExecutionEvent(
        executionId,
        nodeId,
        "completed",
        result.data
      );

      // Emit progress update
      await this.emitExecutionProgress(executionId);

      // Return output data in the expected format for the queue
      const outputData = result.data ? [{ main: result.data.main }] : [];
      return outputData;
    } catch (error) {
      // Enhanced error handling for manual triggers
      const currentContext = this.activeExecutions.get(executionId);
      if (currentContext) {
        const workflow = await db.query.workflows.findFirst({
          where: eq(schema.workflows.id, currentContext.workflowId),
        });
        const workflowNodes = workflow?.nodes as unknown as Node[];
        const currentNode = workflowNodes?.find((n) => n.id === nodeId);

        if (currentNode) {
          const nodeDef = this.nodeService.getNodeDefinitionSync(currentNode.type);
          if (nodeDef?.triggerType) {
            logger.error(`${nodeDef.triggerType} trigger node ${nodeId} execution failed`, {
              executionId,
              triggerType: nodeDef.triggerType,
              error: error instanceof Error ? error.message : "Unknown error",
              triggerDataSize: JSON.stringify(currentContext.triggerData || {}).length,
              nodeParameters: Object.keys(currentNode.parameters || {}),
            });
          }
        }

        // Continue with error handling
        if (currentNode && currentNode.type === "workflow-called") {
          logger.error(
            `Workflow-called trigger node ${nodeId} execution failed (legacy log)`,
            {
              executionId,
              error: error instanceof Error ? error.message : "Unknown error",
              triggerDataSize: JSON.stringify(currentContext.triggerData || {}).length,
              nodeParameters: Object.keys(currentNode.parameters || {}),
            }
          );
        }
      }

      await this.handleNodeExecutionError(
        executionId,
        nodeId,
        error as Error,
        retryCount
      );
      throw error;
    }
  }

  /**
   * Build execution graph from workflow nodes and connections
   */
  private buildExecutionGraph(
    nodes: Node[],
    connections: Connection[]
  ): ExecutionGraph {
    const nodeMap = new Map<string, Node>();
    const adjacencyList = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    // Initialize maps
    for (const node of nodes) {
      nodeMap.set(node.id, node);
      adjacencyList.set(node.id, []);
      inDegree.set(node.id, 0);
    }

    // Build adjacency list and calculate in-degrees
    logger.info(
      `Building execution graph with ${connections.length} connections`,
      {
        connections: connections.map((c) => ({
          source: c.sourceNodeId,
          target: c.targetNodeId,
        })),
      }
    );

    for (const connection of connections) {
      const sourceId = connection.sourceNodeId;
      const targetId = connection.targetNodeId;

      if (adjacencyList.has(sourceId) && inDegree.has(targetId)) {
        adjacencyList.get(sourceId)!.push(targetId);
        inDegree.set(targetId, inDegree.get(targetId)! + 1);
        logger.debug(`Added connection: ${sourceId} -> ${targetId}`);
      } else {
        logger.warn(
          `Invalid connection: ${sourceId} -> ${targetId} (nodes not found)`
        );
      }
    }

    // Perform topological sort
    const executionOrder = this.topologicalSort(adjacencyList, inDegree);

    return {
      nodes: nodeMap,
      connections,
      adjacencyList,
      inDegree,
      executionOrder,
    };
  }

  /**
   * Perform topological sort to determine node execution order
   */
  private topologicalSort(
    adjacencyList: Map<string, string[]>,
    inDegree: Map<string, number>
  ): string[] {
    const queue: string[] = [];
    const result: string[] = [];
    const inDegreeClone = new Map(inDegree);

    // Find all nodes with no incoming edges
    for (const [nodeId, degree] of inDegreeClone) {
      if (degree === 0) {
        queue.push(nodeId);
      }
    }

    while (queue.length > 0) {
      const currentNode = queue.shift()!;
      result.push(currentNode);

      // Process all neighbors
      const neighbors = adjacencyList.get(currentNode) || [];
      for (const neighbor of neighbors) {
        const newDegree = inDegreeClone.get(neighbor)! - 1;
        inDegreeClone.set(neighbor, newDegree);

        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }

    // Check for cycles
    if (result.length !== adjacencyList.size) {
      throw new Error("Workflow contains cycles - cannot execute");
    }

    return result;
  }

  /**
   * Execute nodes in topological order
   */
  private async executeNodesInOrder(
    context: ExecutionContext,
    graph: ExecutionGraph
  ): Promise<void> {
    logger.info(
      `Executing nodes in order for execution ${context.executionId}`,
      {
        executionOrder: graph.executionOrder,
        totalNodes: graph.executionOrder.length,
        connections: graph.connections.length,
      }
    );

    for (const nodeId of graph.executionOrder) {
      if (context.cancelled) {
        throw new Error("Execution was cancelled");
      }

      const node = graph.nodes.get(nodeId);
      if (!node || node.disabled) {
        logger.info(
          `Skipping node ${nodeId}: ${!node ? "not found" : "disabled"}`
        );
        continue;
      }

      // Check if this node should be executed based on incoming connections
      const shouldExecute = this.shouldExecuteNode(nodeId, graph, context);

      if (!shouldExecute) {
        logger.info(
          `Skipping node ${nodeId} (${node.type}): No data from incoming branches`,
          {
            nodeType: node.type,
            nodeName: node.name,
          }
        );
        continue;
      }

      logger.info(`Executing node ${nodeId} (${node.type})`, {
        nodeType: node.type,
        nodeName: node.name,
      });

      // Check if this is a loop node
      if (node.type === "loop") {
        await this.executeLoopNode(nodeId, node, graph, context);
      } else {
        // Regular node execution
        const inputData = await this.prepareNodeInputData(nodeId, graph, context);

        await this.nodeQueue.add("execute-node", {
          nodeId,
          executionId: context.executionId,
          inputData,
          retryCount: 0,
        });

        await this.waitForNodeCompletion(context.executionId, nodeId);
        logger.info(`Node ${nodeId} completed execution`);
      }
    }
  }

  /**
   * Execute a loop node with iteration control
   */
  private async executeLoopNode(
    nodeId: string,
    node: Node,
    graph: ExecutionGraph,
    context: ExecutionContext
  ): Promise<void> {
    logger.info(`Starting loop node ${nodeId}`);

    // Find nodes connected to the "loop" output (index 0)
    const loopConnections = graph.connections.filter(
      (conn) => conn.sourceNodeId === nodeId && conn.sourceOutput === "loop"
    );

    // Find nodes connected to the "done" output (index 1)
    const doneConnections = graph.connections.filter(
      (conn) => conn.sourceNodeId === nodeId && conn.sourceOutput === "done"
    );

    let loopComplete = false;
    let iterationCount = 0;
    const maxIterations = 100000; // Safety limit

    while (!loopComplete && iterationCount < maxIterations) {
      if (context.cancelled) {
        throw new Error("Execution was cancelled");
      }

      iterationCount++;
      logger.info(`Loop ${nodeId} - Iteration ${iterationCount}`);

      // Prepare input data for the loop node
      const inputData = await this.prepareNodeInputData(nodeId, graph, context);

      // Execute the loop node
      await this.nodeQueue.add("execute-node", {
        nodeId,
        executionId: context.executionId,
        inputData,
        retryCount: 0,
      });

      await this.waitForNodeCompletion(context.executionId, nodeId);

      // Get the output from the loop node
      const loopOutput = context.nodeOutputs.get(nodeId);

      if (!loopOutput) {
        throw new Error(`Loop node ${nodeId} produced no output`);
      }

      // Check if loop output has data (continue looping)
      const loopData = (loopOutput as any).branches?.["loop"] || [];
      const doneData = (loopOutput as any).branches?.["done"] || [];

      logger.info(`Loop ${nodeId} output:`, {
        loopDataLength: loopData.length,
        doneDataLength: doneData.length,
      });

      if (loopData.length > 0) {
        // Loop has more iterations - execute downstream nodes
        logger.info(`Loop ${nodeId} has data, executing downstream nodes`);

        // Execute all nodes connected to the loop output
        await this.executeLoopIteration(
          nodeId,
          loopConnections,
          graph,
          context
        );
      }

      if (doneData.length > 0) {
        // Loop is complete
        logger.info(`Loop ${nodeId} completed after ${iterationCount} iterations`);
        loopComplete = true;

        // Execute nodes connected to the "done" output
        for (const conn of doneConnections) {
          const targetNode = graph.nodes.get(conn.targetNodeId);
          if (targetNode && !targetNode.disabled) {
            logger.info(`Executing done-connected node ${conn.targetNodeId}`);
            const targetInputData = await this.prepareNodeInputData(
              conn.targetNodeId,
              graph,
              context
            );

            await this.nodeQueue.add("execute-node", {
              nodeId: conn.targetNodeId,
              executionId: context.executionId,
              inputData: targetInputData,
              retryCount: 0,
            });

            await this.waitForNodeCompletion(
              context.executionId,
              conn.targetNodeId
            );
          }
        }
      }

      // If both outputs are empty, loop is stuck
      if (loopData.length === 0 && doneData.length === 0) {
        throw new Error(
          `Loop node ${nodeId} produced no output on either branch - loop is stuck`
        );
      }
    }

    if (iterationCount >= maxIterations) {
      throw new Error(
        `Loop node ${nodeId} exceeded maximum iterations (${maxIterations})`
      );
    }

    logger.info(`Loop node ${nodeId} finished`);
  }

  /**
   * Execute one iteration of a loop (all downstream nodes)
   */
  private async executeLoopIteration(
    loopNodeId: string,
    loopConnections: Connection[],
    graph: ExecutionGraph,
    context: ExecutionContext
  ): Promise<void> {
    // Build a subgraph of nodes reachable from loop output
    const nodesToExecute = this.getLoopIterationNodes(
      loopNodeId,
      loopConnections,
      graph
    );

    logger.info(`Executing ${nodesToExecute.length} nodes in loop iteration`, {
      nodes: nodesToExecute,
    });

    // Execute nodes in order
    for (const nodeId of nodesToExecute) {
      if (context.cancelled) {
        throw new Error("Execution was cancelled");
      }

      const node = graph.nodes.get(nodeId);
      if (!node || node.disabled) {
        continue;
      }

      // Skip if this node connects back to the loop (would create infinite recursion)
      const connectsToLoop = graph.connections.some(
        (conn) => conn.sourceNodeId === nodeId && conn.targetNodeId === loopNodeId
      );

      if (connectsToLoop) {
        logger.info(`Node ${nodeId} connects back to loop, skipping`);
        continue;
      }

      logger.info(`Executing loop iteration node ${nodeId} (${node.type})`);

      const inputData = await this.prepareNodeInputData(nodeId, graph, context);

      await this.nodeQueue.add("execute-node", {
        nodeId,
        executionId: context.executionId,
        inputData,
        retryCount: 0,
      });

      await this.waitForNodeCompletion(context.executionId, nodeId);
    }
  }

  /**
   * Get all nodes that should execute in a loop iteration
   */
  private getLoopIterationNodes(
    loopNodeId: string,
    loopConnections: Connection[],
    graph: ExecutionGraph
  ): string[] {
    const visited = new Set<string>();
    const result: string[] = [];

    // Start with nodes directly connected to loop output
    const queue = loopConnections.map((conn) => conn.targetNodeId);

    while (queue.length > 0) {
      const nodeId = queue.shift()!;

      if (visited.has(nodeId) || nodeId === loopNodeId) {
        continue;
      }

      visited.add(nodeId);
      result.push(nodeId);

      // Add downstream nodes
      const outgoing = graph.connections.filter(
        (conn) => conn.sourceNodeId === nodeId
      );

      for (const conn of outgoing) {
        if (!visited.has(conn.targetNodeId) && conn.targetNodeId !== loopNodeId) {
          queue.push(conn.targetNodeId);
        }
      }
    }

    return result;
  }

  /**
   * Check if a node should be executed based on incoming branch data
   */
  private shouldExecuteNode(
    nodeId: string,
    graph: ExecutionGraph,
    context: ExecutionContext
  ): boolean {
    const node = graph.nodes.get(nodeId);
    logger.info(`[shouldExecuteNode] Checking if node ${nodeId} (${node?.type}) should execute`);
    
    // Find all connections that target this node
    const incomingConnections = graph.connections.filter(
      (conn) => conn.targetNodeId === nodeId
    );

    logger.info(`[shouldExecuteNode] Node ${nodeId} has ${incomingConnections.length} incoming connections`);

    // If no incoming connections, this is a trigger node - always execute
    if (incomingConnections.length === 0) {
      logger.info(`[shouldExecuteNode] Node ${nodeId} is a trigger node - EXECUTE`);
      return true;
    }

    // Check if any incoming connection has data
    for (const connection of incomingConnections) {
      const sourceOutput = context.nodeOutputs.get(connection.sourceNodeId);

      logger.info(`[shouldExecuteNode] Checking connection from ${connection.sourceNodeId} output '${connection.sourceOutput}' to ${nodeId}`);

      if (!sourceOutput) {
        // Source node hasn't executed yet - this shouldn't happen in topological order
        logger.warn(`[shouldExecuteNode] Source node ${connection.sourceNodeId} has no output yet`);
        continue;
      }
      
      logger.info(`[shouldExecuteNode] Source output structure:`, {
        hasMain: !!(sourceOutput as any).main,
        hasBranches: !!(sourceOutput as any).branches,
        mainLength: ((sourceOutput as any).main || []).length,
        branchKeys: Object.keys((sourceOutput as any).branches || {}),
      });

      // Check if this is a branching node
      const hasBranches = (sourceOutput as any).branches;

      if (hasBranches) {
        // For branching nodes, check if the specific branch has data
        const branchName = connection.sourceOutput || "main";
        const branchData = (sourceOutput as any).branches?.[branchName] || [];

        logger.info(
          `[shouldExecuteNode] Checking branch '${branchName}' for node ${nodeId}`,
          {
            sourceNodeId: connection.sourceNodeId,
            branchName,
            branchDataLength: branchData.length,
            allBranches: Object.keys((sourceOutput as any).branches || {}),
          }
        );

        if (branchData.length > 0) {
          // This branch has data, node should execute
          logger.info(`[shouldExecuteNode] Branch '${branchName}' has ${branchData.length} items - EXECUTE node ${nodeId}`);
          return true;
        } else {
          logger.info(`[shouldExecuteNode] Branch '${branchName}' is empty - checking other connections...`);
        }
      } else {
        // For standard nodes, check if main output has data
        const outputItems = (sourceOutput as any).main || [];

        logger.info(`[shouldExecuteNode] Standard node output has ${outputItems.length} items`);

        if (outputItems.length > 0) {
          logger.info(`[shouldExecuteNode] Main output has data - EXECUTE node ${nodeId}`);
          return true;
        }
      }
    }

    // No incoming connections have data - skip this node
    logger.info(`[shouldExecuteNode] No incoming connections have data - SKIP node ${nodeId}`);
    return false;
  }

  /**
   * Recursively get service connections for a node
   * This allows nested service nodes (e.g., Worker Agent's Model/Tools) to be discovered
   * @param nodeId - The node to get service connections for
   * @param graph - The execution graph
   * @param context - The execution context
   * @param depth - Current recursion depth (to prevent infinite loops)
   * @returns Object containing service connections keyed by input name
   */
  private async getNestedServiceConnections(
    nodeId: string,
    graph: ExecutionGraph,
    context: ExecutionContext,
    depth: number = 0
  ): Promise<Record<string, any[]>> {
    const MAX_DEPTH = 3; // Prevent infinite recursion
    
    logger.info(`[NestedServices] Getting nested services for node ${nodeId} at depth ${depth}`);
    
    if (depth >= MAX_DEPTH) {
      logger.debug(`[NestedServices] Max depth reached for node ${nodeId}`);
      return {};
    }
    
    const serviceConnections: Record<string, any[]> = {};
    
    // Find all connections that target this node
    const incomingConnections = graph.connections.filter(
      (conn) => conn.targetNodeId === nodeId
    );
    
    logger.info(`[NestedServices] Found ${incomingConnections.length} incoming connections for ${nodeId}`, {
      connections: incomingConnections.map(c => ({
        source: c.sourceNodeId,
        target: c.targetNodeId,
        targetInput: c.targetInput,
      })),
    });
    
    // Group by target input
    const connectionsByInput = new Map<string, typeof incomingConnections>();
    for (const connection of incomingConnections) {
      const targetInput = connection.targetInput || 'main';
      if (!connectionsByInput.has(targetInput)) {
        connectionsByInput.set(targetInput, []);
      }
      connectionsByInput.get(targetInput)!.push(connection);
    }
    
    logger.info(`[NestedServices] Grouped connections by input for ${nodeId}`, {
      inputs: Array.from(connectionsByInput.keys()),
    });
    
    // Process service inputs only
    for (const [inputName, connections] of connectionsByInput.entries()) {
      const isServiceInput = inputName !== 'main' && inputName !== 'done';
      
      logger.debug(`[NestedServices] Processing input '${inputName}' for ${nodeId}`, {
        isServiceInput,
        connectionCount: connections.length,
      });
      
      if (isServiceInput && connections.length > 0) {
        const serviceNodes: any[] = [];
        
        for (const connection of connections) {
          const sourceNode = graph.nodes.get(connection.sourceNodeId);
          
          logger.info(`[NestedServices] Processing service connection`, {
            sourceNodeId: connection.sourceNodeId,
            sourceNodeFound: !!sourceNode,
            sourceNodeType: sourceNode?.type,
            inputName,
          });
          
          if (sourceNode) {
            const nodeParameters = (sourceNode as any).parameters || {};
            
            // Build credentials mapping
            let credentialsMapping: Record<string, string> = {};
            try {
              const allNodeTypes = await this.nodeService.getNodeTypes();
              const nodeTypeInfo = allNodeTypes.find((nt) => nt.name === sourceNode.type);
              const nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
              
              const { mapping } = await buildCredentialsMapping({
                nodeParameters,
                nodeTypeProperties,
                userId: context.userId,
                legacyCredentials: (sourceNode as any).credentials,
                logPrefix: "[ExecutionEngine-NestedService]",
              });
              
              credentialsMapping = mapping;
            } catch (error) {
              logger.warn(`[NestedServices] Failed to build credentials for ${connection.sourceNodeId}`, {
                error: error instanceof Error ? error.message : "Unknown error",
              });
            }
            
            // Recursively get this service node's own service connections
            logger.info(`[NestedServices] Recursively getting services for ${connection.sourceNodeId}`);
            const nestedServices = await this.getNestedServiceConnections(
              connection.sourceNodeId,
              graph,
              context,
              depth + 1
            );
            
            logger.info(`[NestedServices] Got nested services for ${connection.sourceNodeId}`, {
              nestedServiceKeys: Object.keys(nestedServices),
              nestedServiceCounts: Object.fromEntries(
                Object.entries(nestedServices).map(([k, v]) => [k, v.length])
              ),
            });
            
            serviceNodes.push({
              id: sourceNode.id,
              type: sourceNode.type,
              nodeId: connection.sourceNodeId,
              parameters: nodeParameters,
              credentials: credentialsMapping,
              // Include nested service connections (e.g., Worker's Model, Tools)
              inputData: Object.keys(nestedServices).length > 0 ? nestedServices : undefined,
            });
          }
        }
        
        if (serviceNodes.length > 0) {
          serviceConnections[inputName] = serviceNodes;
          logger.info(`[NestedServices] Added ${serviceNodes.length} service nodes for input '${inputName}'`);
        }
      }
    }
    
    logger.info(`[NestedServices] Completed for ${nodeId}`, {
      serviceConnectionKeys: Object.keys(serviceConnections),
    });
    
    return serviceConnections;
  }

  /**
   * Prepare input data for a node based on its connections
   */
  private async prepareNodeInputData(
    nodeId: string,
    graph: ExecutionGraph,
    context: ExecutionContext
  ): Promise<NodeInputData> {
    const inputData: NodeInputData = { main: [[]] };

    // Find all connections that target this node
    const incomingConnections = graph.connections.filter(
      (conn) => conn.targetNodeId === nodeId
    );

    if (incomingConnections.length === 0) {
      // This is a trigger node, prepare trigger data properly
      const node = graph.nodes.get(nodeId);

      if (node) {
        const nodeDef = this.nodeService.getNodeDefinitionSync(node.type);
        
        if (nodeDef?.triggerType) {
          // For trigger nodes, pass the trigger data as the first item
          // The trigger node will handle validation and processing
          const triggerInput = context.triggerData || {};

          // Log trigger data for debugging
          logger.debug(`Preparing ${nodeDef.triggerType} trigger input data for node ${nodeId}`, {
            triggerType: nodeDef.triggerType,
            triggerDataKeys: Object.keys(triggerInput),
            triggerDataSize: JSON.stringify(triggerInput).length,
          });

          inputData.main = [[{ json: triggerInput }]];
        }
      }
      
      // Legacy handling for workflow-called (keeping for backward compatibility)
      if (node && node.type === "workflow-called") {
        const triggerInput = context.triggerData || {};

        // Log trigger data for debugging
        logger.debug(
          `Preparing workflow-called trigger input data for node ${nodeId}`,
          {
            triggerDataKeys: Object.keys(triggerInput),
            triggerDataSize: JSON.stringify(triggerInput).length,
          }
        );

        inputData.main = [[{ json: triggerInput }]];
      } else {
        // For other trigger types, use empty trigger data
        inputData.main = [[context.triggerData || {}]];
      }
    } else {
      // Group connections by target input name (for nodes with multiple named inputs like AI Agent)
      const connectionsByInput = new Map<string, typeof incomingConnections>();
      
      for (const connection of incomingConnections) {
        const targetInput = connection.targetInput || 'main';
        if (!connectionsByInput.has(targetInput)) {
          connectionsByInput.set(targetInput, []);
        }
        connectionsByInput.get(targetInput)!.push(connection);
      }

      // Process each named input
      for (const [inputName, connections] of connectionsByInput.entries()) {
        // Check if this is a service input (model, memory, tools, etc.)
        // Service inputs should receive node references, not data
        const isServiceInput = inputName !== 'main' && inputName !== 'done';
        
        if (isServiceInput && connections.length > 0) {
          // For service inputs, store references to the connected nodes
          const serviceNodes: any[] = [];
          
          logger.info(`[PrepareInput] Processing service input '${inputName}' for node ${nodeId}`, {
            connectionCount: connections.length,
          });
          
          for (const connection of connections) {
            const sourceNode = graph.nodes.get(connection.sourceNodeId);
            
            logger.info(`[PrepareInput] Processing service node connection`, {
              sourceNodeId: connection.sourceNodeId,
              sourceNodeType: sourceNode?.type,
              targetInput: inputName,
            });
            
            if (sourceNode) {
              const nodeParameters = (sourceNode as any).parameters || {};
              
              // Build credentials mapping using shared utility
              let credentialsMapping: Record<string, string> = {};
              try {
                const allNodeTypes = await this.nodeService.getNodeTypes();
                const nodeTypeInfo = allNodeTypes.find((nt) => nt.name === sourceNode.type);
                const nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
                
                const { mapping } = await buildCredentialsMapping({
                  nodeParameters,
                  nodeTypeProperties,
                  userId: context.userId,
                  legacyCredentials: (sourceNode as any).credentials,
                  logPrefix: "[ExecutionEngine-ServiceNode]",
                });
                
                credentialsMapping = mapping;
              } catch (error) {
                logger.warn(`Failed to build credentials mapping for service node ${connection.sourceNodeId}`, {
                  error: error instanceof Error ? error.message : "Unknown error",
                });
              }
              
              // Get nested service connections for this service node
              // This allows nodes like Worker Agent to have their Model/Tools discovered
              logger.info(`[PrepareInput] Getting nested services for ${connection.sourceNodeId} (${sourceNode.type})`);
              const nestedInputData = await this.getNestedServiceConnections(
                connection.sourceNodeId,
                graph,
                context,
                0
              );
              
              logger.info(`[PrepareInput] Nested services result for ${connection.sourceNodeId}`, {
                hasNestedData: Object.keys(nestedInputData).length > 0,
                nestedKeys: Object.keys(nestedInputData),
              });
              
              const serviceNodeData = {
                id: sourceNode.id,
                type: sourceNode.type,
                nodeId: connection.sourceNodeId,
                parameters: nodeParameters,
                credentials: credentialsMapping,
                // Include nested service connections (e.g., Worker's Model, Tools, Memory)
                inputData: Object.keys(nestedInputData).length > 0 ? nestedInputData : undefined,
              };
              
              logger.info(`[PrepareInput] Service node data prepared`, {
                nodeId: connection.sourceNodeId,
                type: sourceNode.type,
                hasInputData: !!serviceNodeData.inputData,
                inputDataKeys: serviceNodeData.inputData ? Object.keys(serviceNodeData.inputData) : [],
              });
              
              serviceNodes.push(serviceNodeData);
            }
          }
          
          // Store service node references
          (inputData as any)[inputName] = serviceNodes;
          
          logger.info(`[PrepareInput] Prepared service input '${inputName}' for node ${nodeId}`, {
            serviceNodeCount: serviceNodes.length,
            serviceNodeTypes: serviceNodes.map(n => n.type),
            hasNestedServices: serviceNodes.some(n => n.inputData),
            nestedServiceDetails: serviceNodes.map(n => ({
              type: n.type,
              inputDataKeys: n.inputData ? Object.keys(n.inputData) : [],
            })),
          });
        } else {
          // Regular data input - process normally
          const sourceDataPerConnection: any[][] = [];

          for (const connection of connections) {
            const sourceOutput = context.nodeOutputs.get(connection.sourceNodeId);
            const connectionData: any[] = [];

            if (sourceOutput) {
              // Check if this is a branching node (has branches property)
              const hasBranches = (sourceOutput as any).branches;

              if (hasBranches) {
                // For branching nodes (like IfElse), only use data from the specific output branch
                const branchName = connection.sourceOutput || "main";
                const branchData = (sourceOutput as any).branches?.[branchName] || [];

                logger.debug(`Using branch data from ${connection.sourceNodeId}`, {
                  branchName,
                  itemCount: branchData.length,
                  availableBranches: Object.keys((sourceOutput as any).branches || {}),
                });

                connectionData.push(...branchData);
              } else {
                // For standard nodes, use main output
                const outputItems = (sourceOutput as any).main || [];
                connectionData.push(...outputItems);
              }
            }
            
            // Add this connection's data as a separate array
            sourceDataPerConnection.push(connectionData);
          }

          // Store data for this named input
          if (sourceDataPerConnection.length > 1) {
            // Multiple connections to same input: keep them separate (2D array)
            (inputData as any)[inputName] = sourceDataPerConnection;
          } else if (sourceDataPerConnection.length === 1) {
            // Single connection: use existing format for backward compatibility
            const singleConnectionData = sourceDataPerConnection[0];
            // If no source data, provide empty object
            if (singleConnectionData.length === 0) {
              singleConnectionData.push({ json: {} });
            }
            (inputData as any)[inputName] = [singleConnectionData];
          }
        }
      }

      // Ensure 'main' input exists for backward compatibility
      if (!inputData.main) {
        inputData.main = [[{ json: {} }]];
      }
    }

    return inputData;
  }

  /**
   * Wait for node execution to complete
   */
  private async waitForNodeCompletion(
    executionId: string,
    nodeId: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const checkInterval = setInterval(async () => {
        try {
          const nodeExecution = await db.query.nodeExecutions.findFirst({
            where: and(
              eq(schema.nodeExecutions.executionId, executionId),
              eq(schema.nodeExecutions.nodeId, nodeId)
            ),
          });

          if (nodeExecution) {
            if (nodeExecution.status === NodeExecutionStatus.SUCCESS) {
              clearInterval(checkInterval);
              resolve();
            } else if (nodeExecution.status === NodeExecutionStatus.ERROR) {
              clearInterval(checkInterval);
              reject(new Error(`Node ${nodeId} execution failed`));
            }
          }
        } catch (error) {
          clearInterval(checkInterval);
          reject(error);
        }
      }, 100); // Check every 100ms

      // Timeout after 5 minutes
      setTimeout(() => {
        clearInterval(checkInterval);
        reject(new Error(`Node ${nodeId} execution timeout`));
      }, 300000);
    });
  }

  /**
   * Complete execution
   */
  private async completeExecution(executionId: string): Promise<void> {
    await db
      .update(schema.executions)
      .set({
        status: ExecutionStatus.SUCCESS,
        finishedAt: new Date(),
      })
      .where(eq(schema.executions.id, executionId));

    this.activeExecutions.delete(executionId);

    this.emitExecutionEvent({
      executionId,
      type: "completed",
      timestamp: new Date(),
    });

    logger.info(`Completed execution ${executionId}`);
  }

  /**
   * Fail execution
   */
  private async failExecution(
    executionId: string,
    error: Error
  ): Promise<void> {
    const executionError = {
      message: error.message,
      stack: error.stack,
      timestamp: new Date(),
    };

    await db
      .update(schema.executions)
      .set({
        status: ExecutionStatus.ERROR,
        finishedAt: new Date(),
        error: executionError,
      })
      .where(eq(schema.executions.id, executionId));

    this.activeExecutions.delete(executionId);

    this.emitExecutionEvent({
      executionId,
      type: "failed",
      error: executionError,
      timestamp: new Date(),
    });

    logger.error(`Failed execution ${executionId}:`, error);
  }

  /**
   * Handle node execution error with retry logic
   */
  private async handleNodeExecutionError(
    executionId: string,
    nodeId: string,
    error: Error,
    retryCount: number
  ): Promise<void> {
    const shouldRetry =
      retryCount < this.retryConfig.maxRetries && this.isRetryableError(error);

    if (shouldRetry) {
      const delay = Math.min(
        this.retryConfig.retryDelay *
        Math.pow(this.retryConfig.backoffMultiplier, retryCount),
        this.retryConfig.maxRetryDelay
      );

      logger.warn(
        `Retrying node ${nodeId} execution (attempt ${retryCount + 1
        }) after ${delay}ms`
      );

      // Schedule retry
      setTimeout(async () => {
        const context = this.activeExecutions.get(executionId);
        if (context && !context.cancelled) {
          const inputData = await this.prepareNodeInputData(
            nodeId,
            this.buildExecutionGraph([], []), // This needs the actual graph
            context
          );

          await this.nodeQueue.add("execute-node", {
            nodeId,
            executionId,
            inputData,
            retryCount: retryCount + 1,
          });
        }
      }, delay);
    } else {
      // Update node execution as failed
      await db
        .update(schema.nodeExecutions)
        .set({
          status: NodeExecutionStatus.ERROR,
          error: {
            message: error.message,
            stack: error.stack,
            timestamp: new Date(),
          },
          finishedAt: new Date(),
        })
        .where(
          and(
            eq(schema.nodeExecutions.executionId, executionId),
            eq(schema.nodeExecutions.nodeId, nodeId)
          )
        );

      this.emitExecutionEvent({
        executionId,
        type: "node-failed",
        nodeId,
        error: {
          message: error.message,
          stack: error.stack,
          timestamp: new Date(),
        },
        timestamp: new Date(),
      });

      // Emit node-specific event
      this.emitNodeExecutionEvent(executionId, nodeId, "failed", {
        error: error.message,
      });

      // Emit progress update
      await this.emitExecutionProgress(executionId);

      // Fail the entire execution
      await this.failExecution(executionId, error);
    }
  }

  /**
   * Check if error is retryable
   */
  private isRetryableError(error: Error): boolean {
    return this.retryConfig.retryableErrors.some((retryableError) =>
      error.message.includes(retryableError)
    );
  }

  /**
   * Emit execution event
   */
  private emitExecutionEvent(eventData: ExecutionEventData): void {
    this.emit("execution-event", eventData);
    logger.debug(`Execution event: ${eventData.type}`, eventData);
  }

  /**
   * Emit execution progress update
   */
  private async emitExecutionProgress(executionId: string): Promise<void> {
    try {
      const progress = await this.getExecutionProgress(executionId);
      if (progress) {
        this.emit("execution-progress", progress);
        logger.debug(
          `Execution progress: ${progress.completedNodes}/${progress.totalNodes}`,
          progress
        );
      }
    } catch (error) {
      logger.error(
        `Failed to emit execution progress for ${executionId}:`,
        error
      );
    }
  }

  /**
   * Emit node execution event
   */
  private emitNodeExecutionEvent(
    executionId: string,
    nodeId: string,
    type: "started" | "completed" | "failed",
    data?: any
  ): void {
    this.emit("node-execution-event", {
      executionId,
      nodeId,
      type,
      data,
      timestamp: new Date(),
    });
    logger.debug(`Node execution event: ${type} for ${nodeId}`, {
      executionId,
      nodeId,
      type,
    });
  }

  /**
   * Determine the trigger type for a workflow
   */
  private determineTriggerType(nodes: Node[]): string {
    // Find trigger nodes using node definitions
    const triggerNodes = nodes.filter((node) => {
      const nodeDef = this.nodeService.getNodeDefinitionSync(node.type);
      return nodeDef?.triggerType !== undefined;
    });

    if (triggerNodes.length === 0) {
      return "unknown";
    }

    // Return the trigger type from the first trigger node
    const firstTrigger = triggerNodes[0];
    const nodeDef = this.nodeService.getNodeDefinitionSync(firstTrigger.type);
    return nodeDef?.triggerType || firstTrigger.type;
  }

  /**
   * Cleanup resources
   */
  async shutdown(): Promise<void> {
    logger.info("Shutting down execution engine...");

    // Close queues
    await this.executionWorker.close();
    await this.nodeWorker.close();
    await this.executionQueue.close();
    await this.nodeQueue.close();

    // Clear active executions
    this.activeExecutions.clear();

    logger.info("Execution engine shutdown complete");
  }
}
