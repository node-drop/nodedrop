import { DeadlineError, workflowTimeout } from "./Limits";
import { observeTrigger } from "./TriggerResultObserver";
import { claimPause, persistPause, readPause, stopPausedRun } from "./WaitLifecycle";
import { carriesData, planDataFlow } from "./DataFlowPlan";
import { DuplicateRetryError, RUN_SNAPSHOT_VERSION } from "./RunSnapshot";
import { queueRequired } from "../../config/execution";
import { cloud } from "../../cloud/domains";
/**
 * RealtimeExecutionEngine - WebSocket-first execution engine
 * 
 * This engine executes workflows node-by-node with real-time WebSocket updates.
 * No blocking, no polling - pure event-driven execution.
 * 
 * Supports two execution modes:
 * - Direct execution (legacy): In-memory execution for backward compatibility
 * - Queue execution: Redis-backed BullMQ queue for horizontal scaling
 */

import { buildNodeIdToNameMap } from "@nodedrop/utils";
import { and, eq, inArray } from "drizzle-orm";
import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { EventEmitter } from "events";
import { v4 as uuidv4 } from "uuid";
import * as schema from "../../db/schema";
import { type ExecutionResult, ExecutionStatus, NodeExecutionStatus } from "../../types/database";
import { buildCredentialsMapping, extractCredentialProperties } from "../../utils/credentialHelpers";
import { logger } from "../../utils/logger";
import { NodeService } from "../nodes/NodeService";
import { ExecutionQueueService, getExecutionQueueService } from "./ExecutionQueueService";
import { ExecutionPauseError } from "../../errors/ExecutionPauseError";

import { StoredExecutionState } from "../../db/schema/scheduled-waits";
import { WaitStateManager } from "./WaitStateManager";

interface WorkflowNode {
    id: string;
    name: string;
    type: string;
    parameters: any;
    settings?: any;
    position?: { x: number; y: number };
    disabled?: boolean;
    credentials?: string[]; // Array of credential IDs
}

interface WorkflowConnection {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    sourceOutput?: string;
    targetInput?: string;
}

interface DirectOptions {
    captureSnapshot?: boolean;
    retryOf?: string;
    saveToDatabase?: boolean;
    workspaceId?: string | null;
    singleNodeMode?: boolean;
    trigger?: { id: string; finish: (result: ExecutionResult) => void };
}

interface ExecutionContext {
    segmentStartedAt: number;
    workspaceId?: string | null;
    finish?: (result: ExecutionResult) => void;
    executionId: string;
    workflowId: string;
    userId: string;
    triggerData: any;
    nodeOutputs: Map<string, any>;
    nodeIdToName: Map<string, string>; // Map nodeId -> nodeName for $node["Name"] support
    connections: WorkflowConnection[]; // Store connections for branch checking
    nodes: any[]; // Store nodes for service input resolution
    status: "running" | "completed" | "failed" | "cancelled" | "paused";
    startTime: number;
    currentNodeId?: string;
    saveToDatabase?: boolean; // Whether to save execution to database
    singleNodeMode?: boolean; // Whether this is a single node execution (skip upstream checks)
    useQueue?: boolean; // Whether this execution is using the queue system
}

export class RealtimeExecutionEngine extends EventEmitter {
    private db: NodePgDatabase<typeof schema>;
    private nodeService: NodeService;
    private activeExecutions: Map<string, ExecutionContext> = new Map();
    private queueService: ExecutionQueueService | null = null;
    private queueInitialized: boolean = false;
    private draining = false;

    beginDrain(): void {
        this.draining = true;
    }

    hasRunningExecutions(): boolean {
        return Array.from(this.activeExecutions.values()).some(context => context.status === "running");
    }
    
    // Memory leak prevention
    private readonly MAX_ACTIVE_EXECUTIONS = 50;

    constructor(db: NodePgDatabase<typeof schema>, nodeService: NodeService) {
        super();
        this.db = db;
        this.nodeService = nodeService;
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
            logger.info("[RealtimeExecution] Queue service initialized");
        } catch (error) {
            logger.error("[RealtimeExecution] Failed to initialize queue service", { error });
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
     * Build credentials mapping from node's credential IDs
     * Maps credential type to credential ID for node execution
     * Uses shared utility from credentialHelpers
     */
    private async buildNodeCredentialsMapping(node: WorkflowNode, userId: string, workspaceId?: string): Promise<Record<string, string>> {
        logger.info(`[RealtimeExecution] Building credentials mapping for node ${node.id}`, {
            nodeType: node.type,
            nodeParameters: Object.keys(node.parameters || {}),
            hasCredentials: !!node.credentials,
            credentialsLength: node.credentials?.length || 0,
        });

        // Get node type definition for credential properties
        let nodeTypeProperties: any[] = [];
        try {
            const nodeTypeInfo = await this.nodeService.executionDefinition(node.type, workspaceId);
            nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
        } catch (error) {
            logger.error(`[RealtimeExecution] Failed to get node type definition`, { error });
        }

        // Use shared utility for credential mapping
        const { mapping, warnings } = await buildCredentialsMapping({
            nodeParameters: node.parameters || {},
            nodeTypeProperties,
            userId,
            legacyCredentials: node.credentials,
            logPrefix: "[RealtimeExecution]",
        });

        // Log any warnings
        if (warnings.length > 0) {
            logger.warn(`[RealtimeExecution] Credential mapping warnings for node ${node.id}:`, { warnings });
        }

        logger.info(`[RealtimeExecution] Final credentials mapping for node ${node.id}:`, {
            count: Object.keys(mapping).length,
        });

        return mapping;
    }

    /**
     * Start workflow execution (non-blocking)
     * Returns execution ID immediately and executes in background
     * 
     * Supports two modes:
     * - useQueue: true - Uses Redis-backed BullMQ queue for horizontal scaling
     * - useQueue: false (default) - Direct in-memory execution for backward compatibility
     */
    async startExecution(
        workflowId: string,
        userId: string,
        triggerNodeId: string,
        triggerData: any,
        nodes: WorkflowNode[],
        connections: WorkflowConnection[],
        options?: DirectOptions & { useQueue?: boolean }
    ): Promise<string> {
        if (this.draining) throw new Error("Execution service shutting down");
        if (!triggerNodeId || !Array.isArray(nodes) || !nodes.some(node => node.id === triggerNodeId) ||
            !Array.isArray(connections)) throw new Error("Invalid execution graph or start node");
        const useQueue = queueRequired(options?.useQueue);


        // If queue mode is requested and queue is available, use queue-based execution
        if (useQueue) {
            if (!this.isQueueAvailable() || !this.queueService) throw new Error("Execution queue unavailable");
            logger.info("[RealtimeExecution] Using queue-based execution", {
                workflowId,
                triggerNodeId,
            });

            try {
                const executionId = await this.queueService.createExecutionJob({
                    triggerExecutionId: options?.trigger?.id,
                    workflowId,
                    userId,
                    triggerNodeId,
                    triggerData,
                    nodes,
                    connections,
                    options: {
                        saveToDatabase: options?.saveToDatabase,
                        workspaceId: options?.workspaceId,
                        singleNodeMode: options?.singleNodeMode,
                        captureSnapshot: options?.captureSnapshot,
                        retryOf: options?.retryOf,
                    },
                });

                if (options?.trigger) observeTrigger(executionId, options.trigger.finish);
                // Emit execution started event for WebSocket notification
                this.emit("execution-started", {
                    executionId,
                    workflowId,
                    userId,
                    timestamp: new Date(),
                    useQueue: true,
                });

                return executionId;
            } catch (error) {
                logger.error("[RealtimeExecution] Queue submission failed", { error });
                throw error;
            }
        }

        // Direct execution (legacy mode)
        return this.startDirectExecution(
            workflowId,
            userId,
            triggerNodeId,
            triggerData,
            nodes,
            connections,
            options
        );
    }

    /**
     * Start direct in-memory execution (legacy mode)
     * Used when queue is not available or not requested
     */
    private async startDirectExecution(
        workflowId: string,
        userId: string,
        triggerNodeId: string,
        triggerData: any,
        nodes: WorkflowNode[],
        connections: WorkflowConnection[],
        options?: DirectOptions
    ): Promise<string> {
        // Check limit before creating new execution to prevent memory leaks
        if (this.activeExecutions.size >= this.MAX_ACTIVE_EXECUTIONS) {
            // Clean up oldest completed/failed executions
            const toDelete: string[] = [];
            for (const [id, ctx] of this.activeExecutions.entries()) {
                if (ctx.status === 'completed' || ctx.status === 'cancelled' || ctx.status === 'failed') {
                    toDelete.push(id);
                    if (toDelete.length >= 10) break; // Remove 10 at a time
                }
            }
            toDelete.forEach(id => {
                this.activeExecutions.delete(id);
                logger.info(`[RealtimeExecution] Cleaned up completed execution: ${id}`);
            });
            
            if (this.activeExecutions.size >= this.MAX_ACTIVE_EXECUTIONS) {
                logger.error(`[RealtimeExecution] Too many concurrent executions: ${this.activeExecutions.size}`);
                throw new Error('Too many concurrent executions. Please try again later.');
            }
        }

        const executionId = options?.trigger?.id ?? uuidv4();
        if (this.activeExecutions.has(executionId)) throw new Error("Execution already active");

        logger.info(`[RealtimeExecution] Starting execution ${executionId}`, {
            workflowId,
            triggerNodeId,
            activeExecutions: this.activeExecutions.size,
        });

        // Create execution context
        const saveToDatabase = options?.saveToDatabase !== false; // Default to true
        
        // Build nodeId -> nodeName mapping for $node["Name"] expression support
        const nodeIdToName = buildNodeIdToNameMap(nodes);
        
        const context: ExecutionContext = {
            segmentStartedAt: Date.now(),
            executionId,
            workflowId,
            userId,
            workspaceId: options?.workspaceId,
            triggerData,
            nodeOutputs: new Map(),
            nodeIdToName, // Map nodeId -> nodeName for $node["Name"] support
            connections, // Store connections for branch checking
            nodes, // Store nodes for service input resolution
            status: "running",
            startTime: Date.now(),
            finish: options?.trigger?.finish,
            saveToDatabase, // Store in context for later use
            singleNodeMode: options?.singleNodeMode || false, // Flag for single node execution
        };

        const insert = async (client: Pick<typeof this.db, "insert">) => {
            const inserted = await client
                .insert(schema.executions)
                .values({
                    id: executionId,
                    workflowId, // Direct field assignment instead of connect
                    workspaceId: options?.workspaceId || null, // Denormalized for efficient workspace-level queries
                    status: ExecutionStatus.RUNNING,
                    startedAt: new Date(),
                    triggerData: triggerData ?? null,
                    retryOf: options?.retryOf,
                    ...(options?.captureSnapshot && {
                        workflowSnapshot: { nodes, connections, triggerNodeId, queued: false },
                        snapshotVersion: RUN_SNAPSHOT_VERSION,
                    }),
                }).onConflictDoNothing({ target: schema.executions.retryOf }).returning({ id: schema.executions.id });
            if (!inserted.length) throw new DuplicateRetryError();
        };
        if (cloud) {
            const { reserveCloudRun } = await import("../../cloud/quota");
            await this.db.transaction(async tx => {
                if (saveToDatabase) await insert(tx);
                await reserveCloudRun(options?.workspaceId, userId, tx);
            });
        } else if (saveToDatabase) {
            await insert(this.db);
        } else {
            logger.info(`⏭️  Skipping database save for realtime execution ${executionId} (saveToDatabase: false)`, {
                executionId,
                workflowId,
            });
        }

        this.activeExecutions.set(executionId, context);
        // Emit execution started event
        this.emit("execution-started", {
            executionId,
            workflowId,
            userId,
            timestamp: new Date(),
        });

        // Execute workflow in background (don't await)
        this.executeWorkflow(executionId, triggerNodeId, nodes, connections).catch(
            (error) => {
                logger.error(`[RealtimeExecution] Execution ${executionId} failed`, { error });
                this.failExecution(executionId, error);
            }
        );

        return executionId;
    }

    /**
     * Execute workflow node by node
     */
    private async executeWorkflow(
        executionId: string,
        startNodeId: string,
        nodes: WorkflowNode[],
        connections: WorkflowConnection[]
    ): Promise<void> {
        const context = this.activeExecutions.get(executionId);
        if (!context) {
            throw new Error(`Execution context not found: ${executionId}`);
        }

        try {
            // Build execution graph
            const nodeMap = new Map(nodes.map((n) => [n.id, n]));
            const graph = this.buildExecutionGraph(nodes, connections);
            
            // Waits, loops, nested services and single-node actions retain
            // their dedicated control paths and resume semantics.
            let plan: ReturnType<typeof planDataFlow> | undefined;
            if (!context.singleNodeMode) {
                try {
                    plan = planDataFlow(nodes, connections, startNodeId);
                } catch {
                    // A direct workflow can contain disconnected triggers or service inputs.
                }
            }
            if (plan) {
                for (const id of plan.sequence(context.nodeOutputs)) {
                    if (context.status !== "running") break;
                    if (plan.active(id, context.nodeOutputs)) {
                        await this.executeNode(executionId, id, nodeMap, graph, context, true);
                    }
                }
            } else {
                await this.executeNode(executionId, startNodeId, nodeMap, graph, context);
            }

            // Check if execution was paused (webhook wait)
            if (context.status === "paused") {
                logger.info(`[RealtimeExecution] Execution ${executionId} paused for webhook wait`);
                // Don't mark as completed - it will be resumed later
                return;
            }

            // Mark execution as completed
            await this.completeExecution(executionId);
        } catch (error) {
            // Don't throw - just mark execution as failed
            // This prevents the error from propagating and marking completed nodes as failed
            await this.failExecution(executionId, error);
        } finally {
            this.nodeService.clearExecutionState(executionId);
        }
    }

    /**
     * Check if a node is a service node (has no inputs)
     * Service nodes include model, memory, and tool nodes
     * Excludes trigger nodes (like chat, webhook) which have no inputs but should execute
     */
    // TODO: We want change types, (dont do it automatically)
    private async isServiceNode(nodeType: string, workspaceId?: string): Promise<boolean> {
        try {
            const nodeTypeInfo = await this.nodeService.executionDefinition(nodeType, workspaceId);
            
            if (!nodeTypeInfo) {
                return false;
            }
            
            // Trigger nodes (executionCapability: "trigger") should not be treated as service nodes
            // even if they have no inputs
            if (nodeTypeInfo.executionCapability === "trigger") {
                return false;
            }
            
            // Service nodes have no inputs (inputs: [])
            return Array.isArray(nodeTypeInfo.inputs) && nodeTypeInfo.inputs.length === 0;
        } catch (error) {
            logger.error(`[RealtimeExecution] Failed to check if node is service node`, { nodeType, error });
            return false;
        }
    }

    /**
     * Validate a service node (model, memory, tool, or worker agent)
     */
    private validateServiceNode(
        serviceNode: any,
        nodeDefinition: any,
        _inputName: string
    ): { valid: boolean; errors: string[] } {
        const errors: string[] = [];
        
        // Validate that the service node is a valid service node
        // Service nodes either:
        // 1. Have no inputs (inputs: []) - traditional service nodes like models, tools
        // 2. Have only service inputs (no 'main' input) - like worker-agent which has modelService, toolService
        if (nodeDefinition && Array.isArray(nodeDefinition.inputs) && nodeDefinition.inputs.length > 0) {
            const hasMainInput = nodeDefinition.inputs.includes('main');
            if (hasMainInput) {
                errors.push(
                    `Invalid service node: ${serviceNode.type} has a 'main' input and cannot be used as a service node`
                );
            }
            // If it only has service inputs (no 'main'), it's valid as a service node
        }
        
        // Validate required parameters
        if (nodeDefinition && nodeDefinition.properties) {
            const properties = Array.isArray(nodeDefinition.properties) 
                ? nodeDefinition.properties 
                : [];
            
            for (const property of properties) {
                if (property.required && !serviceNode.parameters?.[property.name]) {
                    errors.push(
                        `${serviceNode.type}: Missing required parameter '${property.displayName || property.name}'`
                    );
                }
            }
        }
        
        // Check if node has credential-type properties that are required
        if (nodeDefinition && nodeDefinition.properties) {
            const properties = Array.isArray(nodeDefinition.properties) 
                ? nodeDefinition.properties 
                : [];
            
            for (const property of properties) {
                if (property.type === 'credential' && property.required) {
                    const hasCredentials = serviceNode.credentials && Object.keys(serviceNode.credentials).length > 0;
                    const hasCredentialInParams = serviceNode.parameters && 
                        Object.values(serviceNode.parameters).some((v: any) => 
                            typeof v === 'string' && v.startsWith('cred_')
                        );
                    
                    if (!hasCredentials && !hasCredentialInParams) {
                        errors.push(
                            `${serviceNode.type}: Missing required credentials. Please configure API credentials.`
                        );
                        break; // Only report once per node
                    }
                }
            }
        }
        
        return {
            valid: errors.length === 0,
            errors,
        };
    }

    /**
     * Execute a single node and its downstream nodes
     */
    private async executeNode(
        executionId: string,
        nodeId: string,
        nodeMap: Map<string, WorkflowNode>,
        graph: Map<string, string[]>,
        context: ExecutionContext,
        planned = false
    ): Promise<void> {
        const node = nodeMap.get(nodeId);
        
        
        if (!node) {
            throw new Error("Execution graph contains an unknown node");
        }

        // Skip disabled nodes
        if (node.disabled) {
            logger.info(`[RealtimeExecution] Skipping disabled node ${nodeId}`);
            return;
        }
        
        // Skip service nodes (they are called by other nodes, not executed directly)
        // Service nodes are identified by having no inputs (inputs: [])
        // This includes model nodes, memory nodes, and tool nodes
        const isServiceNode = await this.isServiceNode(node.type, context.workspaceId ?? undefined);
        
        
        if (isServiceNode) {
            logger.info(`[RealtimeExecution] Skipping service node ${nodeId} (${node.type}) - will be called by parent node`);
            
            if (planned) return;
            // Still execute downstream nodes
            const downstreamNodes = graph.get(nodeId) || [];
            for (const downstreamNodeId of downstreamNodes) {
                await this.executeNode(executionId, downstreamNodeId, nodeMap, graph, context);
            }
            
            return;
        }

        // Check if execution was cancelled
        if (context.status === "cancelled") {
            logger.info(`[RealtimeExecution] Execution ${executionId} was cancelled`);
            return;
        }

        // Check if this is a loop node - handle specially
        if (!planned && node.type === "loop") {
            await this.executeLoopNode(executionId, nodeId, node, nodeMap, graph, context);
            return;
        }

        // ⚠️ CRITICAL FIX: Wait for ALL upstream nodes to complete before executing
        // This prevents race conditions where a node executes before all its inputs are ready
        // Skip upstream node checks in single node mode
        if (!planned && !context.singleNodeMode) {
            // Example: If a node uses {{ $node["A"].value }} and {{ $node["B"].value }},
            // we must wait for BOTH A and B to complete, not just one of them
            const incomingConnections = context.connections.filter(
                (conn) => conn.targetNodeId === nodeId
            );
            
            if (incomingConnections.length > 0) {
                // Filter out service connections - connections to service inputs (not 'main')
                // Service inputs include: modelService, memoryService, toolService, agentService, etc.
                // These nodes are called by the parent node, not executed independently
                const mainConnections = incomingConnections.filter(conn => {
                    const targetInput = conn.targetInput || 'main';
                    const isServiceInput = targetInput !== 'main' && targetInput.toLowerCase().includes('service');
                    if (isServiceInput) {
                        logger.debug(`[RealtimeExecution] Skipping service connection from ${conn.sourceNodeId} to ${nodeId} (input: ${targetInput})`);
                    }
                    return !isServiceInput;
                });
                
                const upstreamNodeIds = [...new Set(mainConnections.map(conn => conn.sourceNodeId))];
                
                // Filter out service nodes from upstream dependencies
                // Service nodes (model, memory, tools) don't execute independently and shouldn't be waited for
                const nonServiceUpstreamNodeIds: string[] = [];
                for (const upstreamId of upstreamNodeIds) {
                    const upstreamNode = nodeMap.get(upstreamId);
                    if (upstreamNode) {
                        const isService = await this.isServiceNode(upstreamNode.type, context.workspaceId ?? undefined);
                        if (!isService) {
                            nonServiceUpstreamNodeIds.push(upstreamId);
                        } else {
                            logger.debug(`[RealtimeExecution] Skipping service node ${upstreamId} (${upstreamNode.type}) from upstream dependencies`);
                        }
                    }
                }
                
                const missingUpstreamNodes = nonServiceUpstreamNodeIds.filter(
                    upstreamId => !context.nodeOutputs.has(upstreamId)
                );
                
                if (missingUpstreamNodes.length > 0) {
                    logger.info(`[RealtimeExecution] Node ${nodeId} waiting for upstream nodes to complete`, {
                        nodeId,
                        nodeName: node.name,
                        totalUpstream: nonServiceUpstreamNodeIds.length,
                        missingUpstream: missingUpstreamNodes.length,
                        missingNodeIds: missingUpstreamNodes,
                        completedNodeIds: nonServiceUpstreamNodeIds.filter(id => context.nodeOutputs.has(id)),
                    });
                    
                    // Don't execute yet - upstream nodes will trigger this node when they complete
                    return;
                }
                
                logger.info(`[RealtimeExecution] All upstream nodes completed for ${nodeId}`, {
                    nodeId,
                    nodeName: node.name,
                    upstreamCount: nonServiceUpstreamNodeIds.length,
                    upstreamNodeIds: nonServiceUpstreamNodeIds,
                });
            }
        } else {
            logger.info(`[RealtimeExecution] Single node mode - skipping upstream node checks for ${nodeId}`);
        }

        context.currentNodeId = nodeId;

        logger.info(`[RealtimeExecution] Executing node ${nodeId} (${node.name})`);

        // Emit node started event
        this.emit("node-started", {
            executionId,
            nodeId,
            nodeName: node.name,
            nodeType: node.type,
            timestamp: new Date(),
        });

        // Create node execution record (if saveToDatabase is enabled)
        let nodeExecution: any = null;
        if (context.saveToDatabase !== false) {
            const result = await this.db
                .insert(schema.nodeExecutions)
                .values({
                    nodeId,
                    executionId,
                    status: NodeExecutionStatus.RUNNING,
                    startedAt: new Date(),
                })
                .returning();
            nodeExecution = result[0];
        }

        const cancelled = async () => {
            if (context.status !== "cancelled") return false;
            if (nodeExecution) {
                await this.db.update(schema.nodeExecutions)
                    .set({ status: NodeExecutionStatus.CANCELLED, finishedAt: new Date() })
                    .where(and(eq(schema.nodeExecutions.id, nodeExecution.id), eq(schema.nodeExecutions.status, NodeExecutionStatus.RUNNING)));
            }
            return true;
        };
        try {
            // Get input data from connected nodes
            const inputData = await this.getNodeInputData(nodeId, graph, context);

            // Execute the node
            const startTime = Date.now();

            // Build credentials mapping from node's credential IDs
            const credentialsMapping = await this.buildNodeCredentialsMapping(node, context.userId, context.workspaceId ?? undefined);

            if (await cancelled()) return;
            const result = await this.nodeService.executeNode(
                node.type,
                node.parameters,
                inputData,
                credentialsMapping, // Pass credentials mapping
                executionId,
                context.userId,
                { timeout: workflowTimeout - (Date.now() - context.segmentStartedAt), nodeId, workspaceId: context.workspaceId ?? undefined, isCancelled: () => context.status === "cancelled" }, // Pass nodeId for logging
                context.workflowId,
                node.settings, // Pass node settings (includes continueOnFail)
                context.nodeOutputs, // Pass node outputs for $node expression resolution
                context.nodeIdToName // Pass nodeId -> nodeName mapping for $node["Name"] support
            );

            if (await cancelled()) return;
            const duration = Date.now() - startTime;

            logger.debug(`[RealtimeExecution] Node ${nodeId} execution result`, {
                success: result.success,
                hasData: !!result.data,
                hasError: !!result.error,
                dataKeys: result.data ? Object.keys(result.data) : [],
                mainDataLength: result.data?.main ? result.data.main.length : 0,
            });

            // Check if execution failed
            // If result.success is false but we have data, it means continueOnFail is enabled
            if (!result.success) {
                if (result.data) {
                    // continueOnFail is enabled - treat as success with error data
                    logger.info(`[RealtimeExecution] Node ${nodeId} failed but continuing (continueOnFail enabled)`, {
                        hasData: true,
                        dataKeys: Object.keys(result.data),
                        mainDataLength: result.data.main ? result.data.main.length : 0,
                    });
                } else {
                    // No data returned - actual failure
                    logger.error(`[RealtimeExecution] Node ${nodeId} failed without data - stopping execution`, {
                        error: result.error?.message,
                    });
                    throw new Error(result.error?.message || "Node execution failed");
                }
            }

            // Store output data (even if there was an error but continueOnFail is enabled)
            context.nodeOutputs.set(nodeId, result.data);

            // Update node execution record (if saveToDatabase is enabled)
            if (context.saveToDatabase !== false && nodeExecution) {
                await this.db
                    .update(schema.nodeExecutions)
                    .set({
                        status: NodeExecutionStatus.SUCCESS,
                        outputData: result.data as any,
                        finishedAt: new Date(),
                    })
                    .where(eq(schema.nodeExecutions.id, nodeExecution.id));
            }

            // Find which edges/connections will be activated by this node
            // For branching nodes (like IfElse), only include connections where the branch has data
            const allConnections = context.connections.filter((conn) => conn.sourceNodeId === nodeId);
            const activeConnections: any[] = [];

            for (const conn of allConnections) {
                const outputBranch = conn.sourceOutput || "main";

                if (carriesData(result.data, outputBranch)) {
                    activeConnections.push({
                        id: conn.id,
                        sourceNodeId: conn.sourceNodeId,
                        targetNodeId: conn.targetNodeId,
                        sourceOutput: conn.sourceOutput,
                    });
                }
            }

            logger.debug(`[RealtimeExecution] Node ${nodeId} completed - active connections`, {
                totalConnections: allConnections.length,
                activeConnectionsCount: activeConnections.length,
                activeConnections,
                hasBranches: !!result.data?.branches,
            });

            // Emit node completed event with active connections
            this.emit("node-completed", {
                executionId,
                nodeId,
                nodeName: node.name,
                nodeType: node.type,
                outputData: result.data,
                duration,
                timestamp: new Date(),
                activeConnections, // NEW: Include which connections are active
            });

            logger.debug(
                `[RealtimeExecution] Node ${nodeId} completed in ${duration}ms`
            );

            // Execute downstream nodes (outside try-catch so errors don't affect this node)
        } catch (error: any) {
            if (await cancelled()) return;
            // Check if this is a pause error (webhook wait)
            if (ExecutionPauseError.isExecutionPauseError(error)) {
                logger.info(`[RealtimeExecution] Node ${nodeId} paused for webhook wait`, {
                    waitId: error.waitId,
                    resumeUrl: error.resumeUrl,
                });

                // Save execution state for later resume
                await this.saveExecutionStateForResume(context, error.waitId, nodeId, nodeMap);

                if (context.saveToDatabase !== false && nodeExecution) {
                    const changed = await persistPause(executionId, nodeExecution.id, error.waitId,
                        error.outputData ? { main: [{ json: error.outputData }] } : null);
                    if (!changed) return;
                }

                // Emit node-paused event
                this.emit("node-paused", {
                    executionId,
                    nodeId,
                    nodeName: node.name,
                    nodeType: node.type,
                    waitId: error.waitId,
                    resumeUrl: error.resumeUrl,
                    expiresAt: error.resumeAt,
                    timestamp: new Date(),
                });

                // Emit execution-paused event
                this.emit("execution-paused", {
                    executionId,
                    workflowId: context.workflowId,
                    pausedAtNodeId: nodeId,
                    waitId: error.waitId,
                    resumeUrl: error.resumeUrl,
                    timestamp: new Date(),
                });

                // Don't throw - just return to stop execution gracefully
                // Set context status to paused so parent knows to stop
                context.status = "paused";
                
                // Clean up active execution context after a delay
                // The state is saved in DB, so we don't need to keep it in memory
                setTimeout(() => {
                    const ctx = this.activeExecutions.get(executionId);
                    if (ctx === context && ctx.status === "paused") {
                        this.activeExecutions.delete(executionId);
                        logger.debug(`[RealtimeExecution] Cleaned up paused execution context: ${executionId}`);
                    }
                }, 30000); // 30 second delay to allow any pending operations
                
                return;
            }

            logger.error(`[RealtimeExecution] Node ${nodeId} failed`, { error });

            // Update node execution record (if saveToDatabase is enabled)
            if (context.saveToDatabase !== false && nodeExecution) {
                await this.db
                    .update(schema.nodeExecutions)
                    .set({
                        status: NodeExecutionStatus.ERROR,
                        error: {
                            message: error.message,
                            ...(error instanceof DeadlineError ? { code: "OUTCOME_UNKNOWN" } : {}),
                        },
                        finishedAt: new Date(),
                    })
                    .where(eq(schema.nodeExecutions.id, nodeExecution.id));
            }

            // Emit node failed event
            this.emit("node-failed", {
                executionId,
                nodeId,
                nodeName: node.name,
                nodeType: node.type,
                error: {
                    message: error.message,
                    stack: error.stack,
                },
                timestamp: new Date(),
            });

            // Throw to stop execution - downstream nodes won't execute
            throw error;
        }

        if (planned) return;
        // Execute downstream nodes AFTER try-catch
        // This way, if a downstream node fails, it doesn't affect this node's status
        
        // If execution was paused (webhook wait), don't execute downstream nodes
        if (context.status === "paused") {
            logger.info(`[RealtimeExecution] Execution paused at node ${nodeId}, not executing downstream nodes`);
            return;
        }
        
        const downstreamNodes = graph.get(nodeId) || [];

        logger.debug(`[RealtimeExecution] Node ${nodeId} has ${downstreamNodes.length} downstream nodes`);

        for (const downstreamNodeId of downstreamNodes) {
            // Check if execution was paused by a previous downstream node
            // Use type assertion since recursive executeNode calls can change status
            if ((context.status as string) === "paused") {
                logger.info(`[RealtimeExecution] Execution paused, stopping downstream execution`);
                return;
            }
            
            // Check if downstream node will have data from this connection
            const willHaveData = this.willNodeHaveData(
                nodeId,
                downstreamNodeId,
                context
            );

            if (!willHaveData) {
                logger.info(`[RealtimeExecution] Skipping downstream node ${downstreamNodeId} - no data from branch`);
                continue;
            }

            await this.executeNode(
                executionId,
                downstreamNodeId,
                nodeMap,
                graph,
                context
            );
        }
    }

    /**
     * Execute a loop node with iteration control
     */
    private async executeLoopNode(
        executionId: string,
        nodeId: string,
        node: WorkflowNode,
        nodeMap: Map<string, WorkflowNode>,
        graph: Map<string, string[]>,
        context: ExecutionContext
    ): Promise<void> {
        logger.info(`[RealtimeExecution] Starting loop node ${nodeId}`);

        // Find connections from this loop node
        const loopConnections = context.connections.filter(
            (conn) => conn.sourceNodeId === nodeId && conn.sourceOutput === "loop"
        );
        const doneConnections = context.connections.filter(
            (conn) => conn.sourceNodeId === nodeId && conn.sourceOutput === "done"
        );

        let loopComplete = false;
        let iterationCount = 0;
        const maxIterations = 100000;

        while (!loopComplete && iterationCount < maxIterations) {
            if (context.status === "cancelled") {
                logger.info(`[RealtimeExecution] Loop cancelled at iteration ${iterationCount}`);
                return;
            }

            iterationCount++;
            logger.info(`[RealtimeExecution] Loop ${nodeId} - Iteration ${iterationCount}`);

            // Execute the loop node itself
            context.currentNodeId = nodeId;

            // Emit node started event
            this.emit("node-started", {
                executionId,
                nodeId,
                nodeName: node.name,
                nodeType: node.type,
                iteration: iterationCount,
                timestamp: new Date(),
            });

            // Create node execution record (if saveToDatabase is enabled)
            let nodeExecution: any = null;
            if (context.saveToDatabase !== false) {
                const result = await this.db
                    .insert(schema.nodeExecutions)
                    .values({
                        nodeId,
                        executionId,
                        status: NodeExecutionStatus.RUNNING,
                        startedAt: new Date(),
                    })
                    .returning();
                nodeExecution = result[0];
            }

            try {
                // Get input data
                const inputData = await this.getNodeInputData(nodeId, graph, context);

                // Execute the loop node
                const startTime = Date.now();

                // Build credentials mapping from node's credential IDs
                const credentialsMapping = await this.buildNodeCredentialsMapping(node, context.userId, context.workspaceId ?? undefined);

                const result = await this.nodeService.executeNode(
                    node.type,
                    node.parameters,
                    inputData,
                    credentialsMapping, // Pass credentials mapping
                    executionId,
                    context.userId,
                    { timeout: workflowTimeout - (Date.now() - context.segmentStartedAt), nodeId, workspaceId: context.workspaceId ?? undefined, isCancelled: () => context.status === "cancelled" }, // Pass nodeId for state management
                    context.workflowId,
                    node.settings,
                    context.nodeOutputs // Pass node outputs for $node expression resolution
                );

                const duration = Date.now() - startTime;

                if (!result.success) {
                    throw new Error(result.error?.message || "Loop node execution failed");
                }

                // Store output
                context.nodeOutputs.set(nodeId, result.data);

                // Update node execution record (if saveToDatabase is enabled)
                if (context.saveToDatabase !== false && nodeExecution) {
                    await this.db
                        .update(schema.nodeExecutions)
                        .set({
                            status: NodeExecutionStatus.SUCCESS,
                            outputData: result.data as any,
                            finishedAt: new Date(),
                        })
                        .where(eq(schema.nodeExecutions.id, nodeExecution.id));
                }

                // Check loop and done outputs
                const loopData = result.data?.branches?.["loop"] || [];
                const doneData = result.data?.branches?.["done"] || [];

                logger.info(`[RealtimeExecution] Loop ${nodeId} output:`, {
                    loopDataLength: loopData.length,
                    doneDataLength: doneData.length,
                    iteration: iterationCount,
                });

                // Emit node completed event
                this.emit("node-completed", {
                    executionId,
                    nodeId,
                    nodeName: node.name,
                    nodeType: node.type,
                    outputData: result.data,
                    duration,
                    iteration: iterationCount,
                    loopDataLength: loopData.length,
                    doneDataLength: doneData.length,
                    timestamp: new Date(),
                });

                // If loop output has data, execute downstream nodes
                if (loopData.length > 0) {
                    logger.info(`[RealtimeExecution] Loop has data, executing downstream nodes`);

                    // Execute all nodes connected to loop output
                    for (const conn of loopConnections) {
                        await this.executeNode(
                            executionId,
                            conn.targetNodeId,
                            nodeMap,
                            graph,
                            context
                        );
                    }
                }

                // If done output has data, loop is complete
                if (doneData.length > 0) {
                    logger.info(`[RealtimeExecution] Loop ${nodeId} completed after ${iterationCount} iterations`);
                    loopComplete = true;

                    // Execute nodes connected to done output
                    for (const conn of doneConnections) {
                        await this.executeNode(
                            executionId,
                            conn.targetNodeId,
                            nodeMap,
                            graph,
                            context
                        );
                    }
                }

                // If both outputs are empty, loop is stuck
                if (loopData.length === 0 && doneData.length === 0) {
                    throw new Error(`Loop node ${nodeId} produced no output - loop is stuck`);
                }
            } catch (error: any) {
                logger.error(`[RealtimeExecution] Loop node ${nodeId} failed`, { error });

                if (context.saveToDatabase !== false && nodeExecution) {
                    await this.db
                        .update(schema.nodeExecutions)
                        .set({
                            status: NodeExecutionStatus.ERROR,
                            error: {
                                message: error.message,
                                stack: error.stack,
                            },
                            finishedAt: new Date(),
                        })
                        .where(eq(schema.nodeExecutions.id, nodeExecution.id));
                }

                this.emit("node-failed", {
                    executionId,
                    nodeId,
                    nodeName: node.name,
                    nodeType: node.type,
                    error: {
                        message: error.message,
                        stack: error.stack,
                    },
                    iteration: iterationCount,
                    timestamp: new Date(),
                });

                throw error;
            }
        }

        if (iterationCount >= maxIterations) {
            throw new Error(`Loop node ${nodeId} exceeded maximum iterations (${maxIterations})`);
        }

        logger.info(`[RealtimeExecution] Loop node ${nodeId} finished`);
    }

    /**
     * Check if a downstream node will have data from a specific source node
     * Used to skip nodes connected to empty branches (e.g., IfElse false branch when condition is true)
     */
    private willNodeHaveData(
        sourceNodeId: string,
        targetNodeId: string,
        context: ExecutionContext
    ): boolean {
        // Find the connection between source and target
        const connection = context.connections.find(
            (conn) => conn.sourceNodeId === sourceNodeId && conn.targetNodeId === targetNodeId
        );

        if (!connection) {
            logger.warn(`[RealtimeExecution] No connection found between ${sourceNodeId} and ${targetNodeId}`);
            return false;
        }

        // Get source node output
        const sourceOutput = context.nodeOutputs.get(sourceNodeId);
        if (!sourceOutput) {
            logger.warn(`[RealtimeExecution] No output data from source node ${sourceNodeId}`);
            return false;
        }

        const outputBranch = connection.sourceOutput || "main";

        logger.info(`[RealtimeExecution] Checking if node ${targetNodeId} will have data from ${sourceNodeId}`, {
            outputBranch,
            hasMetadata: !!sourceOutput.metadata,
            hasBranches: !!sourceOutput.branches,
            branchKeys: sourceOutput.branches ? Object.keys(sourceOutput.branches) : [],
        });

        // Check if source has branches (like IfElse node)
        if (sourceOutput.branches) {
            const branchData = sourceOutput.branches[outputBranch];
            const hasData = Array.isArray(branchData) && branchData.length > 0;

            logger.info(`[RealtimeExecution] Branch '${outputBranch}' has ${Array.isArray(branchData) ? branchData.length : 0} items`, {
                hasData,
            });

            return hasData;
        }

        // For non-branching nodes, check main output
        const mainData = sourceOutput.main;
        const hasData = Array.isArray(mainData) && mainData.length > 0;

        logger.info(`[RealtimeExecution] Main output has ${Array.isArray(mainData) ? mainData.length : 0} items`, {
            hasData,
        });

        return hasData;
    }

    /**
     * Save execution state for later resume (webhook waits)
     * Uses shared WaitStateManager for consistent serialization
     */
    private async saveExecutionStateForResume(
        context: ExecutionContext,
        waitId: string,
        pausedAtNodeId: string,
        _nodeMap: Map<string, WorkflowNode>
    ): Promise<void> {
        await WaitStateManager.saveExecutionState({
            waitId,
            executionId: context.executionId,
            context: {
                nodeOutputs: context.nodeOutputs,
                nodeIdToName: context.nodeIdToName,
                executionPath: [], // RealtimeEngine doesn't track this the same way
                triggerData: context.triggerData,
                triggerNodeId: undefined,
                executionOptions: {
                    saveProgress: true,
                    saveData: true,
                    saveToDatabase: context.saveToDatabase,
                },
                startTime: context.startTime,
            },
            pausedAtNodeId,
        });
    }

    /**
     * Build execution graph (node dependencies)
     */
    private buildExecutionGraph(
        nodes: WorkflowNode[],
        connections: WorkflowConnection[]
    ): Map<string, string[]> {
        const graph = new Map<string, string[]>();

        // Initialize graph with all nodes
        nodes.forEach((node) => {
            graph.set(node.id, []);
        });

        // Build connections
        connections.forEach((conn) => {
            const downstream = graph.get(conn.sourceNodeId) || [];
            downstream.push(conn.targetNodeId);
            graph.set(conn.sourceNodeId, downstream);
        });

        return graph;
    }

    /**
     * Recursively get nested service connections for a node
     * This allows nested service nodes (e.g., Worker Agent's Model/Tools) to be discovered
     */
    private async getNestedServiceConnections(
        nodeId: string,
        context: ExecutionContext,
        depth: number = 0
    ): Promise<Record<string, any[]>> {
        const MAX_DEPTH = 3;
        
        logger.info(`[RealtimeExecution-Nested] Getting nested services for ${nodeId} at depth ${depth}`);
        
        if (depth >= MAX_DEPTH) {
            logger.debug(`[RealtimeExecution-Nested] Max depth reached for ${nodeId}`);
            return {};
        }
        
        const serviceConnections: Record<string, any[]> = {};
        
        // Find connections targeting this node
        const incomingConnections = context.connections.filter(
            (conn) => conn.targetNodeId === nodeId
        );
        
        logger.info(`[RealtimeExecution-Nested] Found ${incomingConnections.length} connections for ${nodeId}`, {
            connections: incomingConnections.map(c => ({
                source: c.sourceNodeId,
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
        
        // Process service inputs only
        for (const [inputName, connections] of connectionsByInput.entries()) {
            const isServiceInput = inputName !== 'main' && inputName !== 'done';
            
            if (isServiceInput && connections.length > 0) {
                const serviceNodes: any[] = [];
                
                for (const connection of connections) {
                    const sourceNode = context.nodes.find((n: any) => n.id === connection.sourceNodeId);
                    
                    logger.info(`[RealtimeExecution-Nested] Processing nested service`, {
                        sourceNodeId: connection.sourceNodeId,
                        sourceNodeType: sourceNode?.type,
                        inputName,
                    });
                    
                    if (sourceNode) {
                        const nodeParameters = sourceNode.parameters || {};
                        
                        // Emit node-started event for nested service node
                        const isToolNode = inputName === 'tools';
                        if (!isToolNode) {
                            logger.info(`[RealtimeExecution-Nested] 🔵 Emitting node-started for nested service node ${sourceNode.id} (${sourceNode.type})`, {
                                executionId: context.executionId,
                                nodeId: sourceNode.id,
                            });
                            this.emit('node-started', {
                                executionId: context.executionId,
                                nodeId: sourceNode.id,
                                nodeName: sourceNode.parameters?.name || sourceNode.type,
                                nodeType: sourceNode.type,
                                timestamp: new Date(),
                            });
                        }
                        
                        // Build credentials mapping
                        let credentialsMapping: Record<string, string> = {};
                        try {
                            const nodeTypeInfo = await this.nodeService.executionDefinition(sourceNode.type, context.workspaceId ?? undefined);
                            const nodeTypeProperties = extractCredentialProperties(nodeTypeInfo);
                            
                            const { mapping } = await buildCredentialsMapping({
                                nodeParameters,
                                nodeTypeProperties,
                                userId: context.userId,
                                legacyCredentials: sourceNode.credentials,
                                logPrefix: "[RealtimeExecution-NestedService]",
                            });
                            
                            credentialsMapping = mapping;
                        } catch (error) {
                            logger.warn(`[RealtimeExecution-Nested] Failed to build credentials for ${connection.sourceNodeId}`, {
                                error: error instanceof Error ? error.message : "Unknown error",
                            });
                        }
                        
                        // Recursively get this service node's own service connections
                        const nestedServices = await this.getNestedServiceConnections(
                            connection.sourceNodeId,
                            context,
                            depth + 1
                        );
                        
                        logger.info(`[RealtimeExecution-Nested] Got nested services for ${connection.sourceNodeId}`, {
                            nestedKeys: Object.keys(nestedServices),
                        });
                        
                        serviceNodes.push({
                            id: sourceNode.id,
                            type: sourceNode.type,
                            nodeId: connection.sourceNodeId,
                            parameters: nodeParameters,
                            credentials: credentialsMapping,
                            inputData: Object.keys(nestedServices).length > 0 ? nestedServices : undefined,
                        });
                        
                        // NOTE: Do NOT emit node-completed here!
                        // Nested service nodes are only being discovered/validated at this point.
                        // The actual execution happens later when the parent node calls them.
                        // The parent node (e.g., Supervisor/Worker Agent) is responsible for
                        // emitting node-completed or node-failed based on actual execution results.
                    }
                }
                
                if (serviceNodes.length > 0) {
                    serviceConnections[inputName] = serviceNodes;
                }
            }
        }
        
        logger.info(`[RealtimeExecution-Nested] Completed for ${nodeId}`, {
            serviceKeys: Object.keys(serviceConnections),
        });
        
        return serviceConnections;
    }

    /**
     * Get input data for a node from its upstream nodes
     */
    private async getNodeInputData(
        nodeId: string,
        graph: Map<string, string[]>,
        context: ExecutionContext
    ): Promise<any> {
        // Find connections targeting this node
        const incomingConnections = context.connections.filter(
            (conn) => conn.targetNodeId === nodeId
        );

        // If no incoming connections, use trigger data
        if (incomingConnections.length === 0) {
            return context.triggerData
                ? { main: [[{ json: context.triggerData }]] }
                : { main: [[]] };
        }

        // Group connections by target input name (for nodes with multiple named inputs like AI Agent)
        const connectionsByInput = new Map<string, typeof incomingConnections>();
        
        for (const connection of incomingConnections) {
            const targetInput = connection.targetInput || 'main';
            if (!connectionsByInput.has(targetInput)) {
                connectionsByInput.set(targetInput, []);
            }
            connectionsByInput.get(targetInput)!.push(connection);
        }

        const inputData: any = {};

        // Process each named input
        for (const [inputName, connections] of connectionsByInput.entries()) {
            // Check if this is a service input (model, memory, tools, etc.)
            // Service inputs should receive node references, not data
            const isServiceInput = inputName !== 'main' && inputName !== 'done';
            
            if (isServiceInput && connections.length > 0) {
                // For service inputs, store references to the connected nodes
                const serviceNodes: any[] = [];
                const validationErrors: string[] = [];
                
                for (const connection of connections) {
                    const sourceNode = context.nodes.find((n: any) => n.id === connection.sourceNodeId);
                    if (sourceNode) {
                        logger.info(`[RealtimeExecution] Processing service node for input '${inputName}'`, {
                            sourceNodeId: sourceNode.id,
                            sourceNodeType: sourceNode.type,
                            hasParameters: !!sourceNode.parameters,
                            hasCredentials: !!sourceNode.credentials,
                            parametersKeys: sourceNode.parameters ? Object.keys(sourceNode.parameters) : [],
                            credentialsKeys: sourceNode.credentials ? Object.keys(sourceNode.credentials) : [],
                        });
                        
                        // Store full node configuration including parameters and credentials
                        // Credentials can be stored in:
                        // 1. A separate credentials field (legacy)
                        // 2. In parameters (for nodes with credential-type properties)
                        const nodeParameters = sourceNode.parameters || {};
                        const nodeCredentials = sourceNode.credentials || {};
                        
                        // Build credentials mapping from parameters
                        // We need to map credential types to credential IDs
                        // For example: { "apiKey": "cred_123" } instead of { "authentication": "cred_123" }
                        const credentialsMapping: Record<string, string> = { ...nodeCredentials };
                        
                        logger.info(`[RealtimeExecution] Initial credentials mapping`, {
                            sourceNodeType: sourceNode.type,
                            credentialsMapping,
                            nodeParameters,
                        });
                        
                        // Get node definition from registry (synchronous access)
                        const nodeDefinition = this.nodeService['nodeRegistry']?.get(sourceNode.type)?.definition;
                        
                        logger.info(`[RealtimeExecution] Node definition lookup`, {
                            sourceNodeType: sourceNode.type,
                            hasNodeDefinition: !!nodeDefinition,
                            hasProperties: !!(nodeDefinition && nodeDefinition.properties),
                            propertiesCount: nodeDefinition && nodeDefinition.properties ? (Array.isArray(nodeDefinition.properties) ? nodeDefinition.properties.length : 0) : 0,
                        });
                        
                        if (nodeDefinition && nodeDefinition.properties) {
                            const properties = Array.isArray(nodeDefinition.properties) 
                                ? nodeDefinition.properties 
                                : [];
                            
                            logger.info(`[RealtimeExecution] Scanning ${properties.length} properties for credentials`, {
                                sourceNodeType: sourceNode.type,
                                propertyNames: properties.map((p: any) => p.name),
                            });
                            
                            // Find credential properties and map their types to IDs
                            for (const property of properties) {
                                logger.info(`[RealtimeExecution] Checking property`, {
                                    propertyName: property.name,
                                    propertyType: property.type,
                                    isCredential: property.type === 'credential',
                                    hasAllowedTypes: !!(property.allowedTypes && property.allowedTypes.length > 0),
                                    allowedTypes: property.allowedTypes,
                                });
                                
                                if (property.type === 'credential' && property.allowedTypes && property.allowedTypes.length > 0) {
                                    const credentialId = nodeParameters[property.name];
                                    
                                    logger.info(`[RealtimeExecution] Found credential property`, {
                                        propertyName: property.name,
                                        allowedTypes: property.allowedTypes,
                                        credentialId,
                                        isValidCredentialId: credentialId && typeof credentialId === 'string',
                                    });
                                    
                                    // Check if this is a valid credential ID (any non-empty string)
                                    if (credentialId && typeof credentialId === 'string' && credentialId.trim().length > 0) {
                                        // Verify credential exists and get its actual type
                                        const cred = await this.db.query.credentials.findFirst({
                                            where: eq(schema.credentials.id, credentialId),
                                            columns: { type: true, userId: true }
                                        });

                                        if (cred) {
                                            if (cred.userId !== context.userId) {
                                                logger.warn("Execution credential unavailable");
                                            } else {
                                                // Map the actual credential type from the database to the credential ID
                                                credentialsMapping[cred.type] = credentialId;
                                                
                                                logger.debug("Mapped credential", {
                                                    nodeType: sourceNode.type,
                                                    parameterName: property.name,
                                                    credentialType: cred.type,
                                                    credentialId,
                                                });
                                            }
                                        } else {
                                            logger.warn("Execution credential unavailable");
                                        }
                                    }
                                }
                            }
                        }
                        
                        // Fallback: Also scan parameters for any credential IDs not yet mapped
                        logger.info(`[RealtimeExecution] Scanning parameters for unmapped credentials`, {
                            sourceNodeType: sourceNode.type,
                            parameterKeys: Object.keys(nodeParameters),
                        });
                        
                        for (const [key, value] of Object.entries(nodeParameters)) {
                            if (typeof value === 'string' && value.startsWith('cred_')) {
                                // Store with parameter name as key if not already mapped by type
                                if (!Object.values(credentialsMapping).includes(value)) {
                                    credentialsMapping[key] = value;
                                    logger.info(`[RealtimeExecution] Added unmapped credential from parameter`, {
                                        parameterName: key,
                                        credentialId: value,
                                    });
                                }
                            }
                        }
                        
                        logger.info(`[RealtimeExecution] Final credentials mapping for service node`, {
                            sourceNodeType: sourceNode.type,
                            sourceNodeId: sourceNode.id,
                            credentialsMapping,
                            credentialsMappingKeys: Object.keys(credentialsMapping),
                        });
                        
                        // FIX: Skip emitting validation events for tool nodes
                        // Tool nodes should only show execution events when actually used (executeTool() call)
                        // Not during validation phase (getDefinition() call)
                        // This prevents UI from showing tool execution when just reading tool schemas
                        const isToolNode = inputName === 'tools';
                        
                        if (!isToolNode) {
                            // Emit node-started event for service node validation (Model, Memory, etc.)
                            this.emit('node-started', {
                                executionId: context.executionId,
                                nodeId: sourceNode.id,
                                nodeName: sourceNode.parameters?.name || sourceNode.type,
                                nodeType: sourceNode.type,
                                timestamp: new Date(),
                            });
                        }
                        
                        // Validate service node based on type
                        const validationResult = this.validateServiceNode(sourceNode, nodeDefinition, inputName);
                        
                        if (!validationResult.valid) {
                            validationErrors.push(...validationResult.errors);
                            logger.error(`[RealtimeExecution] Service node validation failed`, {
                                sourceNodeType: sourceNode.type,
                                sourceNodeId: sourceNode.id,
                                inputName,
                                errors: validationResult.errors,
                            });
                            
                            // FIX: Skip emitting validation failure events for tool nodes
                            // Tool nodes will emit their own failure events if executeTool() fails
                            if (!isToolNode) {
                                // Emit node-failed event for the service node itself (Model, Memory, etc.)
                                this.emit('node-failed', {
                                    executionId: context.executionId,
                                    nodeId: sourceNode.id,
                                    nodeName: sourceNode.parameters?.name || sourceNode.type,
                                    nodeType: sourceNode.type,
                                    error: {
                                        message: validationResult.errors.join(', '),
                                        type: 'validation',
                                    },
                                    timestamp: new Date(),
                                });
                            }
                        } else {
                            // FIX: Skip emitting validation success events for tool nodes
                            // Tool nodes will emit their own completion events after executeTool() succeeds
                            if (!isToolNode) {
                                // Emit node-completed event for successful validation (Model, Memory, etc.)
                                this.emit('node-completed', {
                                    executionId: context.executionId,
                                    nodeId: sourceNode.id,
                                    nodeName: sourceNode.parameters?.name || sourceNode.type,
                                    nodeType: sourceNode.type,
                                    timestamp: new Date(),
                                });
                            }
                            
                            // Get nested service connections for this service node
                            // This allows nodes like Worker Agent to have their Model/Tools discovered
                            logger.info(`[RealtimeExecution] Getting nested services for ${connection.sourceNodeId} (${sourceNode.type})`);
                            const nestedInputData = await this.getNestedServiceConnections(
                                connection.sourceNodeId,
                                context,
                                0
                            );
                            
                            logger.info(`[RealtimeExecution] Nested services result for ${connection.sourceNodeId}`, {
                                hasNestedData: Object.keys(nestedInputData).length > 0,
                                nestedKeys: Object.keys(nestedInputData),
                                nestedDetails: Object.fromEntries(
                                    Object.entries(nestedInputData).map(([k, v]) => [k, (v as any[]).map(n => n.type)])
                                ),
                            });
                            
                            serviceNodes.push({
                                id: sourceNode.id,
                                type: sourceNode.type,
                                nodeId: connection.sourceNodeId,
                                parameters: nodeParameters,
                                credentials: credentialsMapping,
                                // Include nested service connections (e.g., Worker's Model, Tools)
                                inputData: Object.keys(nestedInputData).length > 0 ? nestedInputData : undefined,
                            });
                        }
                    }
                }
                
                // If there are validation errors, emit node-failed event and throw error
                if (validationErrors.length > 0) {
                    const errorMessage = `Service node validation failed for '${inputName}': ${validationErrors.join(', ')}`;
                    
                    // Get the target node from context
                    const targetNode = context.nodes.find((n: any) => n.id === nodeId);
                    
                    logger.error(`[RealtimeExecution] ❌ Service validation failed`, {
                        nodeId,
                        inputName,
                        errors: validationErrors,
                    });
                    
                    // Emit node-failed event for the parent node
                    this.emit('node-failed', {
                        executionId: context.executionId,
                        nodeId,
                        nodeName: targetNode?.parameters?.name || targetNode?.type || 'Unknown',
                        nodeType: targetNode?.type || 'unknown',
                        error: {
                            message: errorMessage,
                            type: 'validation',
                        },
                        timestamp: new Date(),
                    });
                    
                    throw new Error(errorMessage);
                }
                
                // Store service node references
                inputData[inputName] = serviceNodes;
                
                logger.info(`[RealtimeExecution] ✅ Prepared service input '${inputName}' for node ${nodeId}`, {
                    serviceNodeCount: serviceNodes.length,
                    serviceNodeTypes: serviceNodes.map((n: any) => n.type),
                    hasNestedServices: serviceNodes.some((n: any) => n.inputData),
                    serviceNodesDetails: serviceNodes.map((n: any) => ({
                        type: n.type,
                        nodeId: n.nodeId,
                        credentialKeys: Object.keys(n.credentials || {}),
                        credentials: n.credentials,
                        hasInputData: !!n.inputData,
                        inputDataKeys: n.inputData ? Object.keys(n.inputData) : [],
                    })),
                });
            } else {
                // Regular data input - process normally
                const inputsPerConnection: any[][] = [];

                for (const connection of connections) {
                    const sourceOutput = context.nodeOutputs.get(connection.sourceNodeId);
                    const connectionData: any[] = [];

                    if (sourceOutput) {
                        const outputBranch = connection.sourceOutput || "main";

                        logger.info(`[RealtimeExecution] Collecting input for ${nodeId} from ${connection.sourceNodeId}`, {
                            outputBranch,
                            hasBranches: !!sourceOutput.branches,
                        });

                        // Check if source has branches (like IfElse node)
                        if (sourceOutput.branches) {
                            const branchData = sourceOutput.branches[outputBranch];
                            if (Array.isArray(branchData) && branchData.length > 0) {
                                logger.info(`[RealtimeExecution] Using branch '${outputBranch}' data with ${branchData.length} items`);
                                connectionData.push(...branchData);
                            } else {
                                logger.info(`[RealtimeExecution] Branch '${outputBranch}' is empty`);
                            }
                        } else {
                            // For non-branching nodes, use main output
                            const mainData = sourceOutput.main;
                            if (Array.isArray(mainData) && mainData.length > 0) {
                                logger.info(`[RealtimeExecution] Using main output with ${mainData.length} items`);
                                connectionData.push(...mainData);
                            }
                        }
                    }

                    // Add this connection's data as a separate array
                    inputsPerConnection.push(connectionData);
                }

                // Store data for this named input
                if (inputsPerConnection.length > 1) {
                    // Multiple connections to same input: keep them separate (2D array)
                    inputData[inputName] = inputsPerConnection;
                } else if (inputsPerConnection.length === 1) {
                    // Single connection: use existing format for backward compatibility
                    inputData[inputName] = [inputsPerConnection[0]];
                } else {
                    // No connections with data
                    inputData[inputName] = [[]];
                }
            }
        }

        // Ensure 'main' input exists for backward compatibility
        if (!inputData.main) {
            inputData.main = [[]];
        }

        return inputData;
    }

    /**
     * Complete execution
     */
    private async completeExecution(executionId: string): Promise<void> {
        const context = this.activeExecutions.get(executionId);
        if (!context || context.status !== "running") return;

        context.status = "completed";

        if (context.saveToDatabase !== false) {
            await this.db
                .update(schema.executions)
                .set({
                    status: ExecutionStatus.SUCCESS,
                    finishedAt: new Date(),
                })
                .where(and(eq(schema.executions.id, executionId), inArray(schema.executions.status,
                    [ExecutionStatus.RUNNING, ExecutionStatus.PAUSED])));
        }

        context.finish?.({
            success: true,
            data: { executionId, executionData: {
                nodeResults: Object.fromEntries([...context.nodeOutputs].map(([id, data]) => [id, { success: true, data }])),
            } },
        });
        this.emit("execution-completed", {
            executionId,
            duration: Date.now() - context.startTime,
            timestamp: new Date(),
        });

        logger.info(`[RealtimeExecution] Execution ${executionId} completed`);

        // Cleanup after a short delay (reduced from 60s to 5s to prevent memory leaks)
        setTimeout(() => {
            this.activeExecutions.delete(executionId);
            
            // Cleanup socket room if socketService is available
            if (global.socketService) {
                global.socketService.cleanupExecutionRoom(executionId);
            }
            
            logger.debug(`[RealtimeExecution] Cleaned up execution context: ${executionId}`);
        }, 5000); // Reduced from 60000ms to 5000ms
    }

    /**
     * Fail execution
     */
    private async failExecution(executionId: string, error: any, failedNodeId?: string): Promise<void> {
        const context = this.activeExecutions.get(executionId);
        if (!context || context.status !== "running") return;

        context.status = "failed";

        // Get workflow name for error trigger
        let workflowName = "Unknown Workflow";
        let failedNodeName: string | undefined;
        let failedNodeType: string | undefined;
        
        try {
            const workflow = await this.db.query.workflows.findFirst({
                where: eq(schema.workflows.id, context.workflowId),
                columns: { name: true, nodes: true },
            });
            if (workflow) {
                workflowName = workflow.name;
                
                // Find the failed node details
                const nodeId = failedNodeId || context.currentNodeId;
                if (nodeId && workflow.nodes) {
                    const nodes = workflow.nodes as any[];
                    const failedNode = nodes.find((n: any) => n.id === nodeId);
                    if (failedNode) {
                        failedNodeName = failedNode.name;
                        failedNodeType = failedNode.type;
                    }
                }
            }
        } catch (e) {
            logger.warn(`[RealtimeExecution] Could not fetch workflow name for error trigger`, { error: e });
        }

        if (context.saveToDatabase !== false) {
            await this.db
                .update(schema.executions)
                .set({
                    status: ExecutionStatus.ERROR,
                    finishedAt: new Date(),
                    error: {
                        message: error.message,
                        ...(error instanceof DeadlineError ? { code: "OUTCOME_UNKNOWN" } : {}),
                    },
                })
                .where(and(eq(schema.executions.id, executionId), inArray(schema.executions.status,
                    [ExecutionStatus.RUNNING, ExecutionStatus.PAUSED])));
        }

        context.finish?.({
            success: false,
            error: { message: error instanceof Error ? error.message : String(error), timestamp: new Date(), nodeId: failedNodeId },
        });
        // Emit detailed execution-failed event for error triggers
        this.emit("execution-failed", {
            executionId,
            workflowId: context.workflowId,
            workflowName,
            userId: context.userId,
            failedNodeId: failedNodeId || context.currentNodeId,
            failedNodeName,
            failedNodeType,
            error: {
                message: error.message,
                stack: error.stack,
            },
            timestamp: new Date(),
            executionStartedAt: new Date(context.startTime).toISOString(),
            executionMode: context.triggerData?._executionMode || "unknown",
            errorContext: {
                isPartialFailure: false,
            },
        });

        logger.error(`[RealtimeExecution] Execution ${executionId} failed`, { error });

        // Cleanup after a short delay (reduced from 60s to 5s to prevent memory leaks)
        setTimeout(() => {
            this.activeExecutions.delete(executionId);
            
            // Cleanup socket room if socketService is available
            if (global.socketService) {
                global.socketService.cleanupExecutionRoom(executionId);
            }
            
            logger.debug(`[RealtimeExecution] Cleaned up failed execution context: ${executionId}`);
        }, 5000); // Reduced from 60000ms to 5000ms
    }

    /**
     * Cancel execution
     * Supports both direct (in-memory) and queue-based executions
     */
    async cancelExecution(executionId: string): Promise<void> {
        const local = this.activeExecutions.get(executionId);
        if ((!local || local.status === "paused") && await stopPausedRun(executionId)) {
            if (local) local.status = "cancelled";
            this.activeExecutions.delete(executionId);
            this.emit("execution-cancelled", { executionId, timestamp: new Date() });
            return;
        }
        // Local runs stay owned by this engine even when the queue is connected.
        if (!this.activeExecutions.has(executionId) && this.isQueueAvailable() && this.queueService) {
            {
                await this.queueService.cancelExecution(executionId);
                
                this.emit("execution-cancelled", {
                    executionId,
                    timestamp: new Date(),
                });

                logger.info(`[RealtimeExecution] Queue execution ${executionId} cancelled`);
                return;
            }
        }

        // Direct execution cancellation
        const context = this.activeExecutions.get(executionId);
        if (!context) {
            throw new Error(`Execution ${executionId} not found`);
        }

        if (context.status !== "running" && context.status !== "paused") throw new Error("Execution already finished");
        context.status = "cancelled";

        if (context.saveToDatabase !== false) {
            await this.db
                .update(schema.executions)
                .set({
                    status: ExecutionStatus.CANCELLED,
                    cancelledAt: new Date(),
                    finishedAt: new Date(),
                })
                .where(and(eq(schema.executions.id, executionId), inArray(schema.executions.status,
                    [ExecutionStatus.RUNNING, ExecutionStatus.PAUSED])));
        }

        context.finish?.({ success: false, error: { message: "Execution cancelled", timestamp: new Date() } });
        this.emit("execution-cancelled", {
            executionId,
            timestamp: new Date(),
        });

        logger.info(`[RealtimeExecution] Execution ${executionId} cancelled`);

        this.activeExecutions.delete(executionId);
    }

    /**
     * Get execution status
     */
    getExecutionStatus(executionId: string): ExecutionContext | undefined {
        return this.activeExecutions.get(executionId);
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
            logger.error("[RealtimeExecution] Failed to get queue stats", { error });
            return null;
        }
    }

    /**
     * Resume execution from a webhook wait
     * This reconstructs the execution context from saved state and continues from the Wait node
     * Uses shared WaitStateManager for consistent state restoration
     */
    async resumeFromWait(
        waitId: string,
        executionId: string,
        workflowId: string,
        nodeId: string,
        inputData: any,
        executionState: StoredExecutionState | null,
        webhookData?: any
    ): Promise<void> {
        const pause = await readPause(waitId);
        if (!pause || pause.run.id !== executionId || pause.run.workflowId !== workflowId ||
            pause.wait.nodeId !== nodeId) return;
        if (pause.snapshot.queued) {
            if (!this.queueService) throw new Error("Resume queue unavailable");
            await this.queueService.resumeTimer(pause);
            return;
        }
        if (queueRequired()) {
            await stopPausedRun(executionId, "Direct wait requires the original execution mode", waitId);
            return;
        }
        const waitNodeOutput = await claimPause(pause, webhookData);
        if (!waitNodeOutput) return;
        logger.info("[RealtimeExecution] Resuming execution from wait", {
            waitId,
            executionId,
            workflowId,
            nodeId,
            hasExecutionState: !!executionState,
        });

        try {
            // Use the immutable run snapshot. Never run edits saved during a wait.
            const nodes = pause.snapshot.nodes;
            const connections = pause.snapshot.connections;

            // Build node ID to name mapping
            const nodeIdToName = buildNodeIdToNameMap(nodes);

            // Use WaitStateManager to restore context data if available
            let restoredNodeOutputs = new Map<string, any>();
            let startTime = Date.now();
            let saveToDatabase = true;

            if (pause.state) {
                const restoredData = WaitStateManager.restoreContextFromState(pause.state);
                restoredNodeOutputs = restoredData.nodeOutputs;
                startTime = restoredData.startTime;
                saveToDatabase = restoredData.executionOptions?.saveToDatabase !== false;
            }

            // Reconstruct execution context
            const context: ExecutionContext = {
            segmentStartedAt: Date.now(),
                executionId,
                workflowId,
                userId: pause.userId,
                workspaceId: pause.workspaceId,
                triggerData: pause.run.triggerData ?? {},
                nodeOutputs: restoredNodeOutputs,
                nodeIdToName,
                connections,
                nodes,
                status: "running",
                startTime,
                saveToDatabase,
            };

            // Add the Wait node's output with webhook data using WaitStateManager
            context.nodeOutputs.set(nodeId, waitNodeOutput);

            // Register this context
            this.activeExecutions.set(executionId, context);

            // Emit execution resumed event
            this.emit("execution-resumed", {
                executionId,
                workflowId,
                nodeId,
                waitId,
                timestamp: new Date(),
            });

            // Build execution graph
            const nodeMap = new Map<string, WorkflowNode>(nodes.map((n: any) => [n.id, n]));
            const graph = this.buildExecutionGraph(nodes, connections);

            // Find downstream nodes of the Wait node and execute them
            const downstreamNodes = graph.get(nodeId) || [];

            logger.info("[RealtimeExecution] Executing downstream nodes after wait resume", {
                waitNodeId: nodeId,
                downstreamNodes,
            });

            for (const downstreamNodeId of downstreamNodes) {
                // Check if execution was paused/cancelled
                if (context.status !== "running") {
                    logger.info("[RealtimeExecution] Execution no longer running, stopping resume");
                    return;
                }

                // Check if downstream node will have data
                const willHaveData = this.willNodeHaveData(nodeId, downstreamNodeId, context);
                if (!willHaveData) {
                    logger.info(`[RealtimeExecution] Skipping downstream node ${downstreamNodeId} - no data from branch`);
                    continue;
                }

                await this.executeNode(executionId, downstreamNodeId, nodeMap, graph, context);
            }

            // Check if execution was paused again (nested wait)
            if (context.status === "paused") {
                logger.info("[RealtimeExecution] Execution paused again after resume");
                return;
            }

            // Mark execution as completed
            await this.completeExecution(executionId);

        } catch (error) {
            logger.error("[RealtimeExecution] Failed to resume execution from wait", {
                waitId,
                executionId,
                error: error instanceof Error ? error.message : 'Unknown error',
            });

            // Update execution as failed
            await this.db
                .update(schema.executions)
                .set({
                    status: ExecutionStatus.ERROR,
                    error: { message: "Failed to resume execution" },
                    finishedAt: new Date(),
                })
                .where(and(eq(schema.executions.id, executionId), inArray(schema.executions.status,
                    [ExecutionStatus.RUNNING, ExecutionStatus.PAUSED])));

            // Emit failure event
            this.emit("execution-failed", {
                executionId,
                workflowId,
                error: error instanceof Error ? error.message : 'Unknown error',
                timestamp: new Date(),
            });

            throw error;
        } finally {
            // Clean up active execution context after resume completes or fails
            // (unless it was paused again for another wait)
            const ctx = this.activeExecutions.get(executionId);
            if (ctx && ctx.status !== "paused") {
                // Delay cleanup to allow any pending events to be processed
                setTimeout(() => {
                    this.activeExecutions.delete(executionId);
                    logger.debug(`[RealtimeExecution] Cleaned up resumed execution context: ${executionId}`);
                }, 5000);
            }
        }
    }
}
