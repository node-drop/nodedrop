import { getExecutionStateStore } from "./ExecutionStateStore";
import { workflowScope, executionScope, authorizedWorkflow } from "./ExecutionAccess";
import { DuplicateRetryError, RUN_SNAPSHOT_VERSION, isRunSnapshot } from "./RunSnapshot";
import { queueRequired } from "../../config/execution";
import { eq, and, inArray, desc, gte, lte, count } from 'drizzle-orm';
import { cloud } from "../../cloud/domains";
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../db/client';
import { executions, executionHistory, nodeExecutions } from '../../db/schema/executions';
import { workflows } from '../../db/schema/workflows';
import { AppError } from '../../middleware/errorHandler';
import { Execution, ExecutionFilters, ExecutionStatus, NodeExecution } from '../../types/database';
import { ExecutionOptions, ExecutionStats } from '../../types/execution.types';
import { logger } from '../../utils/logger';
import { RealtimeExecutionEngine } from './RealtimeExecutionEngine';
import { NodeService } from '../nodes/NodeService';
import { getExecutionQueueService, ExecutionQueueService } from './ExecutionQueueService';

/**
 * Options for workspace-scoped queries
 */
interface WorkspaceQueryOptions {
  workspaceId?: string;
}

/**
 * ExecutionService with Drizzle ORM
 * Provides database operations for execution management
 * 
 * Supports two execution modes:
 * - Direct execution (legacy): In-memory execution via RealtimeExecutionEngine
 * - Queue execution: Redis-backed BullMQ queue for horizontal scaling
 */
export class ExecutionServiceDrizzle {
  readonly realtimeEngine: RealtimeExecutionEngine;
  private nodeService: NodeService;
  private queueService: ExecutionQueueService | null = null;
  private queueInitialized: boolean = false;

  constructor(nodeService?: NodeService) {
    this.nodeService = nodeService || new NodeService();
    this.realtimeEngine = new RealtimeExecutionEngine(db as any, this.nodeService);
  }

  /**
   * Initialize the queue service for queue-based execution
   * Call this during application startup to enable queue mode
   */
  async initializeQueue(): Promise<void> {
    if (this.queueInitialized) {
      return;
    }

    try {
      this.queueService = getExecutionQueueService();
      await this.queueService.initialize();
      this.queueInitialized = true;
      logger.info("[ExecutionService] Queue service initialized");
    } catch (error) {
      logger.error("[ExecutionService] Failed to initialize queue service", { error });
      // Don't throw - allow fallback to direct execution
      this.queueService = null;
    }
  }

  /**
   * Check if queue service is available
   */
  isQueueAvailable(): boolean {
    return this.queueInitialized && this.queueService?.isConnected() === true;
  }
  /**
   * Get execution by ID
   */
  async getExecution(
    executionId: string,
    userId: string,
    options?: WorkspaceQueryOptions
  ): Promise<Execution | null> {
    try {
      const whereConditions = [eq(executions.id, executionId), executionScope(userId, options?.workspaceId)];

      const execution = await db.query.executions.findFirst({
        where: whereConditions.length > 1 ? and(...whereConditions) : whereConditions[0],
        with: {
          workflow: {
            columns: {
              id: true,
              name: true,
              description: true,
            },
          },
          nodeExecutions: {
            orderBy: (ne) => [desc(ne.startedAt)],
          },
        },
      });

      if (!execution) {
        logger.warn(`Execution ${executionId} not found`);
        return null;
      }

      return this.mapExecutionToData(execution);
    } catch (error) {
      logger.error(`Failed to get execution ${executionId}:`, error);
      return null;
    }
  }

  /**
   * List executions with filtering and pagination
   */
  async listExecutions(
    userId: string,
    filters: ExecutionFilters = {},
    options?: WorkspaceQueryOptions
  ): Promise<{
    executions: Execution[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    try {
      const {
        status,
        workflowId,
        startDate,
        endDate,
        limit = 20,
        offset = 0,
      } = filters;

      const whereConditions = [];

      whereConditions.push(executionScope(userId, options?.workspaceId));

      if (status) {
        whereConditions.push(eq(executions.status, status));
      }

      if (workflowId) {
        whereConditions.push(eq(executions.workflowId, workflowId));
      }

      if (startDate || endDate) {
        if (startDate) {
          whereConditions.push(gte(executions.startedAt, startDate));
        }
        if (endDate) {
          whereConditions.push(lte(executions.startedAt, endDate));
        }
      }

      const whereClause = whereConditions.length > 0 ? and(...whereConditions) : undefined;

      const [executionList, totalResult] = await Promise.all([
        db.query.executions.findMany({
          where: whereClause,
          limit,
          offset,
          orderBy: (e) => [desc(e.startedAt)],
          with: {
            workflow: {
              columns: {
                id: true,
                name: true,
                description: true,
              },
            },
            nodeExecutions: {
              orderBy: (ne) => [desc(ne.startedAt)],
            },
          },
        }),
        db.select({ count: count() }).from(executions).where(whereClause),
      ]);

      const total = totalResult[0]?.count || 0;
      const page = Math.floor(offset / limit) + 1;
      const totalPages = Math.ceil(total / limit);

      return {
        executions: executionList.map((e) => this.mapExecutionToData(e)),
        total,
        page,
        limit,
        totalPages,
      };
    } catch (error) {
      logger.error(`Failed to list executions for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Create execution record
   */
  async createExecution(
    workflowId: string,
    userId: string,
    status: ExecutionStatus,
    triggerData?: any,
    workflowSnapshot?: any,
    workspaceId?: string | null
  ): Promise<Execution> {
    try {
      const result = await db
        .insert(executions)
        .values({
          workflowId,
          workspaceId: workspaceId || null,
          status,
          triggerData: triggerData || null,
          workflowSnapshot: workflowSnapshot || null,
          startedAt: new Date(),
        })
        .returning();

      if (!result[0]) {
        throw new Error('Failed to create execution');
      }

      return this.mapExecutionToData(result[0]);
    } catch (error) {
      logger.error('Error creating execution:', error);
      throw new AppError(
        'Failed to create execution',
        500,
        'EXECUTION_CREATE_ERROR'
      );
    }
  }

  /**
   * Update execution status
   */
  async updateExecutionStatus(
    executionId: string,
    status: ExecutionStatus,
    actor: { userId: string; workspaceId: string },
    finishedAt?: Date,
    error?: any
  ): Promise<Execution> {
    try {
      const updateData: any = { status, updatedAt: new Date() };

      if (finishedAt) {
        updateData.finishedAt = finishedAt;
      }

      if (error) {
        updateData.error = error;
      }

      const result = await db
        .update(executions)
        .set(updateData)
        .where(and(eq(executions.id, executionId), executionScope(actor.userId, actor.workspaceId, true)))
        .returning();

      if (!result[0]) {
        throw new Error('Execution not found');
      }

      return this.mapExecutionToData(result[0]);
    } catch (error) {
      logger.error(`Failed to update execution ${executionId}:`, error);
      throw new AppError(
        'Failed to update execution',
        500,
        'EXECUTION_UPDATE_ERROR'
      );
    }
  }

  /**
   * Delete execution
   */
  async deleteExecution(executionId: string, workspaceId: string, userId: string): Promise<boolean> {
    try {
      const scope = and(eq(executions.id, executionId), executionScope(userId, workspaceId, true));
      const rows = await db.delete(executions)
        .where(and(scope, inArray(executions.status,
          [ExecutionStatus.SUCCESS, ExecutionStatus.CANCELLED, ExecutionStatus.ERROR, ExecutionStatus.TIMEOUT])))
        .returning({ id: executions.id });
      if (rows.length === 1) return true;
      const existing = await db.query.executions.findFirst({
        columns: { id: true }, where: scope,
      });
      if (existing) throw new AppError("Cancel the active execution before deleting it", 409, "EXECUTION_ACTIVE");
      return false;
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error(`Failed to delete execution ${executionId}:`, error);
      throw new AppError(
        'Failed to delete execution',
        500,
        'EXECUTION_DELETE_ERROR'
      );
    }
  }

  /**
   * Create node execution record
   */
  async createNodeExecution(
    executionId: string,
    nodeId: string,
    status: string,
    inputData?: any,
    outputData?: any,
    error?: any
  ): Promise<NodeExecution> {
    try {
      const result = await db
        .insert(nodeExecutions)
        .values({
          executionId,
          nodeId,
          status,
          inputData: inputData || null,
          outputData: outputData || null,
          error: error || null,
          startedAt: new Date(),
        })
        .returning();

      if (!result[0]) {
        throw new Error('Failed to create node execution');
      }

      return this.mapNodeExecutionToData(result[0]);
    } catch (error) {
      logger.error('Error creating node execution:', error);
      throw new AppError(
        'Failed to create node execution',
        500,
        'NODE_EXECUTION_CREATE_ERROR'
      );
    }
  }

  /**
   * Update node execution
   */
  async updateNodeExecution(
    nodeExecutionId: string,
    status: string,
    outputData?: any,
    error?: any,
    finishedAt?: Date
  ): Promise<NodeExecution> {
    try {
      const updateData: any = { status, updatedAt: new Date() };

      if (outputData) {
        updateData.outputData = outputData;
      }

      if (error) {
        updateData.error = error;
      }

      if (finishedAt) {
        updateData.finishedAt = finishedAt;
      }

      const result = await db
        .update(nodeExecutions)
        .set(updateData)
        .where(eq(nodeExecutions.id, nodeExecutionId))
        .returning();

      if (!result[0]) {
        throw new Error('Node execution not found');
      }

      return this.mapNodeExecutionToData(result[0]);
    } catch (error) {
      logger.error(`Failed to update node execution ${nodeExecutionId}:`, error);
      throw new AppError(
        'Failed to update node execution',
        500,
        'NODE_EXECUTION_UPDATE_ERROR'
      );
    }
  }

  /**
   * Get node execution details
   */
  async getNodeExecution(
    executionId: string,
    nodeId: string,
    userId: string,
    workspaceId: string
  ): Promise<NodeExecution | null> {
    try {
      const nodeExecution = await db.query.nodeExecutions.findFirst({
        where: and(
          eq(nodeExecutions.executionId, executionId),
          inArray(nodeExecutions.executionId, db.select({ id: executions.id }).from(executions).where(executionScope(userId, workspaceId))),
          eq(nodeExecutions.nodeId, nodeId)
        ),
      });

      if (!nodeExecution) {
        return null;
      }

      return this.mapNodeExecutionToData(nodeExecution);
    } catch (error) {
      logger.error(
        `Failed to get node execution ${nodeId} for execution ${executionId}:`,
        error
      );
      return null;
    }
  }

  /**
   * Get execution statistics
   */
  async getExecutionStats(
    userId: string,
    options?: WorkspaceQueryOptions
  ): Promise<ExecutionStats> {
    try {
      const whereConditions = [];

      whereConditions.push(executionScope(userId, options?.workspaceId));

      const whereClause = whereConditions.length > 0 ? and(...whereConditions) : undefined;

      const stats = await Promise.all([
        db.select({ count: count() }).from(executions).where(whereClause),
        db
          .select({ count: count() })
          .from(executions)
          .where(
            whereClause
              ? and(whereClause, eq(executions.status, ExecutionStatus.RUNNING))
              : eq(executions.status, ExecutionStatus.RUNNING)
          ),
        db
          .select({ count: count() })
          .from(executions)
          .where(
            whereClause
              ? and(whereClause, eq(executions.status, ExecutionStatus.SUCCESS))
              : eq(executions.status, ExecutionStatus.SUCCESS)
          ),
        db
          .select({ count: count() })
          .from(executions)
          .where(
            whereClause
              ? and(whereClause, eq(executions.status, ExecutionStatus.ERROR))
              : eq(executions.status, ExecutionStatus.ERROR)
          ),
        db
          .select({ count: count() })
          .from(executions)
          .where(
            whereClause
              ? and(whereClause, eq(executions.status, ExecutionStatus.CANCELLED))
              : eq(executions.status, ExecutionStatus.CANCELLED)
          ),
      ]);

      return {
        totalExecutions: stats[0][0]?.count || 0,
        runningExecutions: stats[1][0]?.count || 0,
        completedExecutions: stats[2][0]?.count || 0,
        failedExecutions: stats[3][0]?.count || 0,
        cancelledExecutions: stats[4][0]?.count || 0,
        averageExecutionTime: 0,
        queueSize: 0,
      };
    } catch (error) {
      logger.error('Failed to get execution stats:', error);
      throw error;
    }
  }

  /**
   * Create execution history record
   */
  async createExecutionHistory(
    executionId: string,
    workflowId: string,
    triggerType: string,
    status: string,
    executedNodes: string[],
    metrics?: any,
    error?: any,
    duration?: number
  ): Promise<void> {
    try {
      await db.insert(executionHistory).values({
        executionId,
        workflowId,
        triggerType,
        startTime: new Date(),
        status,
        executedNodes,
        metrics: metrics || null,
        error: error || null,
        duration: duration || 0,
      });
    } catch (error) {
      logger.error('Error creating execution history:', error);
      throw new AppError(
        'Failed to create execution history',
        500,
        'EXECUTION_HISTORY_CREATE_ERROR'
      );
    }
  }

  /**
   * Map database execution record to data type
   */
  private mapExecutionToData(record: any): Execution {
    return {
      id: record.id,
      workflowId: record.workflowId,
      workspaceId: record.workspaceId,
      status: record.status as ExecutionStatus,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      triggerData: record.triggerData,
      error: record.error,
      retryOf: record.retryOf,
      workflowSnapshot: record.workflowSnapshot,
      nodeExecutions: record.nodeExecutions?.map((ne: any) =>
        this.mapNodeExecutionToData(ne)
      ) || [],
      workflow: record.workflow,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    } as any;
  }

  /**
   * Map database node execution record to data type
   */
  private mapNodeExecutionToData(record: any): NodeExecution {
    return {
      id: record.id,
      nodeId: record.nodeId,
      executionId: record.executionId,
      status: record.status,
      inputData: record.inputData,
      outputData: record.outputData,
      error: record.error,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    } as any;
  }

  /**
   * Execute a single node
   * Executes a node in isolation without waiting for upstream nodes
   * 
   * Supports two modes:
   * - useQueue: true - Uses Redis-backed BullMQ queue for horizontal scaling
   * - useQueue: false (default) - Direct in-memory execution for backward compatibility
   */
  async executeSingleNode(
    workflowId: string,
    nodeId: string,
    userId: string,
    inputData?: any,
    parameters?: any,
    mode: string = 'single',
    workflowData?: any,
    options?: { useQueue?: boolean; workspaceId?: string }
  ): Promise<{ data: any; error?: any }> {
    const useQueue = queueRequired(options?.useQueue);
    const startTime = Date.now();
    
    try {
      logger.info(`Executing single node ${nodeId} in workflow ${workflowId}`, {
        userId,
        mode,
        hasInputData: !!inputData,
        hasParameters: !!parameters,
        useQueue,
      });

      // Get workflow to find the node
      const workflow = await db.query.workflows.findFirst({
        where: and(eq(workflows.id, workflowId), workflowScope(userId, options?.workspaceId, true)),
      });
      if (!workflow) throw new Error("Workflow not found");
      const workflowNodes = workflowData?.nodes ?? workflow.nodes ?? [];
      const workspaceId = workflow.workspaceId;

      // Find the specific node
      const node = workflowNodes.find((n: any) => n.id === nodeId);
      if (!node) {
        throw new Error(`Node ${nodeId} not found in workflow`);
      }

      // If queue mode is requested and queue is available, use queue-based execution
      if (useQueue) {
        if (!this.isQueueAvailable() || !this.queueService) throw new Error("Execution queue unavailable");
        logger.info("[ExecutionService] Using queue-based single node execution", {
          workflowId,
          nodeId,
        });

        const executionId = await this.queueService.createExecutionJob({
          workflowId,
          userId,
          triggerNodeId: nodeId,
          triggerData: inputData || {},
          nodes: [{ ...node, parameters: parameters ?? node.parameters }],
          connections: [], // No connections for single node execution
          options: {
            saveToDatabase: false, // Don't save single node executions to database
            workspaceId,
            singleNodeMode: true,
          },
        });

        // For queue-based single node execution, return immediately with execution ID
        // The actual result will be delivered via WebSocket
        return {
          data: {
            executionId,
            status: 'queued',
            mode: 'queue',
          },
        };
      }

      if (cloud) await (await import("../../cloud/quota")).reserveCloudRun(workspaceId, userId);
      // Direct execution (legacy mode)
      // Get node type info
      const nodeTypeInfo = await this.nodeService.getNodeSchema(node.type);
      if (!nodeTypeInfo) {
        throw new Error(`Unknown node type: ${node.type}`);
      }

      // Prepare node parameters
      const nodeParameters = {
        ...nodeTypeInfo.defaults,
        ...node.parameters,
        ...(parameters || {}),
      };

      // Build credentials mapping using shared utility
      const { buildCredentialsMapping, extractCredentialProperties } = await import('../../utils/credentialHelpers');
      
      const nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
      const { mapping: credentialsMapping } = await buildCredentialsMapping({
        nodeParameters,
        nodeTypeProperties,
        userId,
        legacyCredentials: node.credentials,
        logPrefix: "[ExecutionService-SingleNode]",
      });

      // Prepare input data
      const nodeInputData = inputData || { main: [[]] };

      // Extract nodeOutputs from inputData if provided (for $node expression support)
      const nodeOutputs = new Map();
      const nodeIdToName = new Map();
      
      if (inputData?.nodeOutputs && typeof inputData.nodeOutputs === 'object') {
        for (const [nodeIdOrName, nodeData] of Object.entries(inputData.nodeOutputs)) {
          nodeOutputs.set(nodeIdOrName, nodeData);
          nodeIdToName.set(nodeIdOrName, nodeIdOrName);
        }
        
        logger.info(`[SingleNode] Loaded node context for ${nodeId}`, {
          nodeOutputsSize: nodeOutputs.size,
          nodeIds: Array.from(nodeOutputs.keys()),
        });
      }

      // Use the same ID in the runtime and the caller's result, including node failures.
      const executionId = uuidv4();
      const result = await this.nodeService.executeNode(
        node.type,
        nodeParameters,
        nodeInputData,
        credentialsMapping,
        executionId,
        userId,
        { timeout: 30000, nodeId, workspaceId: workspaceId ?? undefined },
        workflowId,
        node.settings,
        nodeOutputs, // Use nodeOutputs from inputData
        nodeIdToName  // Use nodeIdToName mapping
      );

      const endTime = Date.now();
      const duration = endTime - startTime;

      logger.info(`Single node execution finished for ${nodeId}`, {
        nodeId,
        nodeType: node.type,
        hasData: !!result.data,
        dataKeys: result.data ? Object.keys(result.data) : [],
        duration,
      });

      // Format the response to match the old service structure
      // This ensures consistency between single node and workflow execution
      const nodeExecutionResult = {
        nodeId: nodeId,
        status: result.success ? "completed" : "failed",
        data: result.data ? JSON.parse(JSON.stringify(result.data)) : undefined,
        error: result.success ? undefined : "Node execution failed",
        duration,
      };

      return {
        data: {
          executionId,
          status: result.success ? "completed" : "failed",
          executedNodes: [nodeId],
          failedNodes: result.success ? [] : [nodeId],
          duration,
          hasFailures: !result.success,
          // Include output data in the same format as workflow execution
          nodeExecutions: [nodeExecutionResult],
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const errorStack = error instanceof Error ? error.stack : undefined;
      
      logger.error(`Failed to execute single node ${nodeId}:`, {
        nodeId,
        error: errorMessage,
        stack: errorStack,
      });
      
      // Return error in a way that the route can handle it
      // The route will add it to warnings if present
      return {
        data: null,
        error: {
          message: errorMessage,
          code: 'NODE_EXECUTION_ERROR',
        },
      };
    }
  }

  /**
   * Execute a workflow
   * 
   * Supports two modes:
   * - useQueue: true - Uses Redis-backed BullMQ queue for horizontal scaling
   * - useQueue: false (default) - Direct in-memory execution for backward compatibility
   */
  async executeWorkflow(
    workflowId: string,
    userId: string,
    triggerData?: any,
    options?: ExecutionOptions & { useQueue?: boolean; workspaceId?: string },
    triggerNodeId?: string,
    _workflowData?: any
  ): Promise<{ data: any; error?: any }> {
    const useQueue = queueRequired(options?.useQueue);

    try {
      logger.info(`Executing workflow ${workflowId}`, {
        userId,
        hasTriggerData: !!triggerData,
        triggerNodeId,
        useQueue,
      });

      // Get workflow to extract nodes and connections
      const workflow = await db.query.workflows.findFirst({
        where: and(eq(workflows.id, workflowId), workflowScope(userId, options?.workspaceId, true)),
      });

      if (!workflow) {
        throw new Error(`Workflow ${workflowId} not found`);
      }

      const nodes = (workflow.nodes as any) || [];
      const connections = (workflow.connections as any) || [];

      // Use provided trigger node ID or find first trigger node
      let startNodeId = triggerNodeId;
      if (!startNodeId) {
        const triggerNode = nodes.find((n: any) => n.type === 'trigger' || n.type === 'webhook');
        startNodeId = triggerNode?.id || nodes[0]?.id;
      }

      if (!startNodeId || !nodes.some((node: { id: string }) => node.id === startNodeId)) {
        throw new Error('No trigger node found in workflow');
      }

      // If queue mode is requested and queue is available, use queue-based execution
      if (useQueue) {
        if (!this.isQueueAvailable() || !this.queueService) throw new Error("Execution queue unavailable");
        logger.info("[ExecutionService] Using queue-based execution", {
          workflowId,
          startNodeId,
        });

        const executionId = await this.queueService.createExecutionJob({
          workflowId,
          userId,
          triggerNodeId: startNodeId,
          triggerData: triggerData || {},
          nodes,
          connections,
          options: {
            saveToDatabase: true,
            workspaceId: (workflow as any).workspaceId || null,
            singleNodeMode: false,
            captureSnapshot: true,
          },
        });

        return {
          data: { executionId, status: 'queued' },
        };
      }

      // Start execution via realtime engine (direct mode)
      const executionId = await this.realtimeEngine.startExecution(
        workflowId,
        userId,
        startNodeId,
        triggerData || {},
        nodes,
        connections,
        { saveToDatabase: options?.saveToDatabase ?? true, workspaceId: workflow.workspaceId, captureSnapshot: true }
      );

      return {
        data: { executionId, status: 'started' },
      };
    } catch (error) {
      logger.error(`Failed to execute workflow ${workflowId}:`, error);
      return {
        data: null,
        error: {
          message: error instanceof Error ? error.message : 'Unknown error',
          code: 'WORKFLOW_EXECUTION_ERROR',
        },
      };
    }
  }

  /**
   * Reauthorize the transient preview before reading its result or cancelling it.
   */
  private async transientPreview(executionId: string, userId: string, workspaceId: string) {
    if (!workspaceId || !this.isQueueAvailable()) return null;
    const context = await getExecutionStateStore().getState(executionId);
    if (!context?.singleNodeMode || context.saveToDatabase !== false || !context.triggerNodeId ||
        context.executionId !== executionId || context.userId !== userId || context.workspaceId !== workspaceId ||
        !await authorizedWorkflow(context.workflowId, userId, true, workspaceId)) return null;
    return context;
  }

  async getExecutionProgress(
    executionId: string,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const execution = await db.query.executions.findFirst({
        where: and(eq(executions.id, executionId), executionScope(userId, workspaceId)),
        with: {
          nodeExecutions: {
            orderBy: (ne: any) => [desc(ne.startedAt)],
          },
        },
      });

      if (!execution) {
        // Single-node previews are deliberately absent from persistent history.
        const preview = await this.transientPreview(executionId, userId, workspaceId);
        if (!preview?.triggerNodeId) return null;
        const nodeId = preview.triggerNodeId;
        const completed = preview.status === "completed";
        const failed = preview.status === "failed";
        const terminal = completed || failed || preview.status === "cancelled";
        return {
          executionId, totalNodes: 1, completedNodes: Number(completed), failedNodes: Number(failed),
          status: completed ? "success" : failed ? "error" : preview.status === "pending" ? "queued" : preview.status,
          currentNode: nodeId, startedAt: new Date(preview.startTime),
          singleNodeResult: terminal ? {
            executionId, status: preview.status, hasFailures: failed,
            executedNodes: preview.status === "cancelled" ? [] : [nodeId], failedNodes: failed ? [nodeId] : [],
            nodeExecutions: [{
              nodeId,
              outputData: completed ? await getExecutionStateStore().getNodeOutput(executionId, nodeId) : undefined,
              error: failed ? "Node execution failed" : undefined,
            }],
          } : undefined,
        };
      }

      const nodeExecutionsList = (execution as any).nodeExecutions || [];
      const totalNodes = nodeExecutionsList.length;
      const completedNodes = nodeExecutionsList.filter(
        (ne: any) => ['COMPLETED', 'SUCCESS'].includes(ne.status.toUpperCase())
      ).length;
      const failedNodes = nodeExecutionsList.filter(
        (ne: any) => ['ERROR', 'FAILED'].includes(ne.status.toUpperCase())
      ).length;

      return {
        executionId,
        status: execution.status,
        progress: totalNodes > 0 ? (completedNodes / totalNodes) * 100 : 0,
        totalNodes,
        completedNodes,
        failedNodes,
        currentNode: nodeExecutionsList[0]?.nodeId,
        startedAt: execution.startedAt || new Date(),
        finishedAt: execution.finishedAt || undefined,
      };
    } catch (error) {
      logger.error(`Failed to get execution progress for ${executionId}:`, error);
      return null;
    }
  }

  /**
   * Cancel execution
   */
  async cancelExecution(
    executionId: string,
    userId: string,
    workspaceId: string
  ): Promise<{ success: boolean; data?: any; error?: any }> {
    try {
      const execution = await db.query.executions.findFirst({
        columns: { status: true },
        where: and(eq(executions.id, executionId), executionScope(userId, workspaceId, true)),
      });
      if (!execution) {
        const preview = await this.transientPreview(executionId, userId, workspaceId);
        if (!preview) return { success: false, error: { message: "Execution not found" } };
        if (preview.status !== "pending" && preview.status !== "running") {
          return { success: false, error: { message: "Execution already finished", code: "EXECUTION_FINISHED" } };
        }
      } else if (execution.status !== ExecutionStatus.QUEUED && execution.status !== ExecutionStatus.RUNNING && execution.status !== ExecutionStatus.PAUSED) {
        return { success: false, error: { message: "Execution already finished", code: "EXECUTION_FINISHED" } };
      }
      await this.realtimeEngine.cancelExecution(executionId);

      logger.info(`Execution ${executionId} cancelled by user ${userId}`);

      return {
        success: true,
        data: { executionId, status: ExecutionStatus.CANCELLED },
      };
    } catch (error) {
      logger.error(`Failed to cancel execution ${executionId}:`, error);
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Unknown error',
        },
      };
    }
  }

  /**
   * Retry execution
   */
  async replaySteps(executionId:string,userId:string,workspaceId:string,nodeId:string,mode:string){
    const source=await db.query.executions.findFirst({
      where:and(eq(executions.id,executionId),executionScope(userId,workspaceId,true))
    })
    if(!source)throw new AppError("Execution not found",404)
    if(!["SUCCESS","ERROR","CANCELLED"].includes(source.status)||(source.error as any)?.code==="OUTCOME_UNKNOWN")
      throw new AppError("Resolve the current execution first",409)
    const snapshot=source.workflowSnapshot
    if(source.snapshotVersion!==RUN_SNAPSHOT_VERSION||!isRunSnapshot(snapshot))throw new AppError("Missing run snapshot",409)
    const records=await db.query.nodeExecutions.findMany({where:eq(nodeExecutions.executionId,executionId),
      columns:{nodeId:true,status:true,outputData:true}})
    const {replayPlan}=await import("./ReplayPlan")
    const plan=replayPlan(snapshot,nodeId,mode,records,source.triggerData)
    const useQueue=queueRequired(snapshot.queued)
    const id=await this.realtimeEngine.startExecution(source.workflowId,userId,plan.triggerNodeId,plan.triggerData,
      plan.nodes,plan.connections,{workspaceId,useQueue,saveToDatabase:true,captureSnapshot:true})
    return {executionId:id,sourceExecutionId:executionId,status:useQueue?"queued":"started"}
  }

  async retryExecution(
    executionId: string,
    userId: string,
    workspaceId: string
  ): Promise<{ success: boolean; data?: any; error?: any }> {
    const source = await db.query.executions.findFirst({
      where: and(eq(executions.id, executionId), executionScope(userId, workspaceId, true)),
      columns: {
        workflowId: true, status: true, error: true, triggerData: true,
        workflowSnapshot: true, snapshotVersion: true,
      },
    });
    if (!source) return { success: false, error: { message: "Execution not found" } };
    if ((source.error as { code?: string } | null)?.code === "OUTCOME_UNKNOWN") {
      return { success: false, error: { code: "OUTCOME_UNKNOWN",
        message: "Verify external changes before starting a new run. Automatic replay is disabled." } };
    }
    if (source.status !== ExecutionStatus.ERROR && source.status !== ExecutionStatus.CANCELLED) {
      return { success: false, error: { message: "Only failed or cancelled runs can be retried" } };
    }
    const workflow = await db.query.workflows.findFirst({
      where: and(eq(workflows.id, source.workflowId), workflowScope(userId, workspaceId, true)),
      columns: { id: true },
    });
    if (!workflow) return { success: false, error: { message: "Workflow not found" } };

    // Never replay the current editor draft or accept a graph from the retry request.
    const snapshot = source.workflowSnapshot;
    if (source.snapshotVersion !== RUN_SNAPSHOT_VERSION || !isRunSnapshot(snapshot)) {
      return { success: false, error: { message: "No replayable workflow version was saved for this execution" } };
    }
    const useQueue = queueRequired(snapshot.queued);
    try {
      const nextId = await this.realtimeEngine.startExecution(
        source.workflowId, userId, snapshot.triggerNodeId, source.triggerData,
        snapshot.nodes, snapshot.connections,
        { workspaceId, useQueue, saveToDatabase: true, captureSnapshot: true, retryOf: executionId }
      );
      return {
        success: true,
        data: { executionId: nextId, retryOf: executionId, status: useQueue ? "queued" : "started" },
      };
    } catch (error) {
      if (error instanceof DuplicateRetryError) {
        return { success: false, error: { code: "DUPLICATE_RETRY", message: "This execution already has a retry" } };
      }
      logger.error("Could not start execution retry", { executionId });
      return { success: false, error: { message: "Could not start execution retry" } };
    }
  }

  /**
   * Get queue statistics (if queue is available)
   */
  async getQueueStats(): Promise<{ waiting: number; active: number; completed: number; failed: number; delayed: number } | null> {
    if (!this.isQueueAvailable() || !this.queueService) {
      return null;
    }

    try {
      return await this.queueService.getQueueStats();
    } catch (error) {
      logger.error("[ExecutionService] Failed to get queue stats", { error });
      return null;
    }
  }

  /**
   * Get failed jobs from the queue
   * Returns jobs that have exhausted all retry attempts
   * 
   * @param start - Start index for pagination
   * @param end - End index for pagination
   * @returns Array of failed job information
   */
  async getFailedJobs(start: number, end: number, workspaceId: string, userId: string): Promise<{
    jobs: Array<{
      id: string;
      executionId: string;
      workflowId: string;
      failedReason: string;
      attemptsMade: number;
      timestamp: Date;
      finishedAt: Date | null;
      data: { triggerNodeId: string; singleNodeMode: boolean; lastCompletedNodeId?: string };
    }>;
    total: number;
  } | null> {
    if (!this.isQueueAvailable() || !this.queueService) {
      return null;
    }

    try {
      const allowed = await db.select({ id: workflows.id }).from(workflows)
        .where(workflowScope(userId, workspaceId));
      const ids = new Set(allowed.map(row => row.id));
      const failedJobs = (await this.queueService.getFailedJobs(0, -1))
        .filter(({ data }) => data.options?.workspaceId === workspaceId &&
          data.userId === userId && ids.has(data.workflowId));
      
      const jobs = failedJobs.slice(start, end + 1).map((job) => ({
        id: job.id?.toString() || '',
        executionId: job.data.executionId,
        workflowId: job.data.workflowId,
        failedReason: job.failedReason === 'Workflow execution access revoked'
          ? 'Workflow execution access revoked' : 'Execution failed',
        attemptsMade: job.attemptsMade,
        timestamp: new Date(job.timestamp),
        finishedAt: job.finishedOn ? new Date(job.finishedOn) : null,
        data: {
          triggerNodeId: job.data.triggerNodeId,
          singleNodeMode: job.data.options?.singleNodeMode || false,
          lastCompletedNodeId: job.data.lastCompletedNodeId,
        },
      }));

      return { jobs, total: failedJobs.length };
    } catch (error) {
      logger.error("[ExecutionService] Failed to get failed jobs", { error });
      return null;
    }
  }

  // Job IDs alone confer no access. Recheck membership for each operation.
  private async ownedFailedJob(executionId: string, userId: string, workspaceId: string) {
    if (!this.isQueueAvailable() || !this.queueService) {
      throw new AppError("Execution queue unavailable", 503, "QUEUE_UNAVAILABLE");
    }
    const job = await this.queueService.getJob(executionId);
    if (!job || job.data.userId !== userId || job.data.options.workspaceId !== workspaceId ||
        job.data.executionId !== executionId || !await job.isFailed() ||
        !await authorizedWorkflow(job.data.workflowId, userId, true, workspaceId)) return null;
    return job;
  }

  async dismissFailedJob(executionId: string, userId: string, workspaceId: string) {
    const job = await this.ownedFailedJob(executionId, userId, workspaceId);
    if (!job) return false;
    await job.remove();
    return true;
  }

  async retryFailedJob(executionId: string, userId: string, workspaceId: string) {
    const job = await this.ownedFailedJob(executionId, userId, workspaceId);
    if (!job) return { success: false, error: { message: "Failed job not found" } };
    // Use the same saved graph and unique retry parent as history retries. Never
    // restart a transient node test or replay an arbitrary failed Redis payload.
    const result = await this.retryExecution(executionId, userId, workspaceId);
    if (!result.success) return result;
    return { success: true, data: { ...result.data, newExecutionId: result.data.executionId } };
  }
}
