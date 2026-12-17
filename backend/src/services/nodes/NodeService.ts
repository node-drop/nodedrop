import { assertAppNode } from '../../oauth/appConnection'
import { assertGoogleNode } from '../../oauth/googleConnection'
import { measure } from "../../utils/timings";
import { bounded, DeadlineError, nodeTimeout } from "../execution/Limits";
import type { LoadedPackage } from './OfficialCatalog'
import { workflows } from '../../db/schema/workflows'
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../../db/client';
import { nodeTypes } from '../../db/schema/nodes';
import {
    NodeDefinition,
    NodeExecutionResult,
    NodeInputData,
    NodeOutputData,
    NodeProperty,
    NodeRegistrationResult,
    NodeSchema,
    NodeTypeInfo,
    NodeValidationError,
    NodeValidationResult,
    StandardizedNodeOutput
} from '../../types/node.types';
import { NodeSettingsConfig } from '../../types/settings.types';
import { logger } from '../../utils/logger';
import {
    SecureExecutionOptions,
    SecureExecutionService,
} from '../execution/SecureExecutionService';

/**
 * Options for workspace-scoped queries
 */
interface WorkspaceQueryOptions {
  workspaceId?: string;
}

/**
 * Node registry entry with workspace context
 */
interface NodeRegistryEntry {
  definition: NodeDefinition;
  isCore: boolean;
  workspaceId: string | null;
}

export class NodeService {
  private nodeRegistry = new Map<string, NodeRegistryEntry>();
  private secureExecutionService: SecureExecutionService;
  private initialized = false;

  getCoreNodeCount(): number {
    return Array.from(this.nodeRegistry.values()).filter(entry => entry.isCore).length;
  }

  // Package code is immutable and shared. Availability and version are read per workspace.
  private readonly official = new Map<string, LoadedPackage>()

  bindPackage(pkg: LoadedPackage) {
    for (const def of pkg.definitions) {
      const current = this.official.get(def.name)
      if (current ? current.id !== pkg.id : this.nodeRegistry.has(def.name))
        throw Error('Package conflicts with existing node ' + def.name)
    }
    const previous = [...this.official.values()].find(p => p.id === pkg.id)
    if (previous) this.unbindPackage(previous)
    for (const definition of pkg.definitions) {
      this.official.set(definition.name, pkg)
      this.nodeRegistry.set(definition.name, { definition, isCore: false, workspaceId: null })
    }
  }

  unbindPackage(pkg: LoadedPackage) {
    for (const def of pkg.definitions) {
      if (this.official.get(def.name) !== pkg) continue
      this.official.delete(def.name)
      this.nodeRegistry.delete(def.name)
    }
  }

  private async workflowWorkspace(workflowId: string) {
    return (await db.query.workflows.findFirst({
      where: eq(workflows.id, workflowId), columns: { workspaceId: true },
    }))?.workspaceId ?? undefined
  }

  async executionDefinition(name: string, workspaceId?: string) {
    const node = await this.installedDefinition(name, workspaceId);
    if (!node) return undefined;
    return {
      name, inputs: node.inputs, properties: this.resolveProperties(node.properties || []),
      executionCapability: node.executionCapability || this.getExecutionCapability(node),
    };
  }

  private async installedDefinition(name: string, workspaceId?: string, workflowId?: string) {
    const pkg = this.official.get(name)
    if (!pkg && !name.startsWith('community-')) return this.nodeRegistry.get(name)?.definition
    if (!workspaceId && workflowId) {
      workspaceId = await this.workflowWorkspace(workflowId)
    }
    if (!workspaceId) return undefined
    const { resolveInstallation } = await import('./PackageInstallations')
    return resolveInstallation(name, workspaceId, pkg)
  }

  constructor() {
    this.secureExecutionService = new SecureExecutionService();
  }

  /**
   * Load built-in nodes into memory only (no DB registration, no embeddings)
   * Call this explicitly during server startup
   * All built-in nodes are marked as core nodes
   */
  async loadBuiltInNodes(): Promise<void> {
    if (this.initialized) return;
    
    try {
      logger.info('Loading built-in nodes into memory...');
      const { nodeDiscovery } = await import('../../utils/NodeDiscovery');
      const builtInNodeInfos = await nodeDiscovery.loadAllNodes();
      
      for (const nodeInfo of builtInNodeInfos) {
        this.nodeRegistry.set(nodeInfo.definition.name, {
          definition: nodeInfo.definition,
          isCore: true, // All built-in nodes are core
          workspaceId: null // Core nodes have no workspace
        });
      }
      
      this.initialized = true;
      logger.info(`Loaded ${this.nodeRegistry.size} core nodes into memory`);
    } catch (error) {
      logger.error('Failed to load built-in nodes into memory', { error });
    }
  }

  /**
   * @deprecated Use loadBuiltInNodes() instead. Kept for backward compatibility.
   */
  async waitForInitialization(): Promise<void> {
    await this.loadBuiltInNodes();
  }

  /**
   * Helper to resolve properties - handles both static arrays and dynamic functions
   */
  private resolveProperties(
    properties: NodeProperty[] | (() => NodeProperty[])
  ): NodeProperty[] {
    if (typeof properties === 'function') {
      return properties();
    }
    return properties;
  }

  /**
   * Standardize node output data format for consistent frontend handling
   * All nodes should return data in this format for uniform processing
   */
  private standardizeNodeOutput(
    name: string,
    outputs: NodeOutputData[],
    nodeDefinition?: NodeDefinition
  ): StandardizedNodeOutput {
    // Check if this is a multi-output node with positional outputs (like Loop)
    // These nodes return [{ main: [...] }, { main: [...] }] where position maps to output name
    const hasMultipleOutputs = nodeDefinition && nodeDefinition.outputs.length > 1;
    const allOutputsUseMain = outputs.every(output => 
      Object.keys(output).length === 1 && 'main' in output
    );
    
    if (hasMultipleOutputs && allOutputsUseMain && nodeDefinition) {
      // Positional outputs: map array index to output name
      const branches: Record<string, any[]> = {};
      let mainOutput: any[] = [];

      outputs.forEach((output, index) => {
        const outputName = nodeDefinition.outputs[index] || `output${index}`;
        const outputData = output.main || [];
        branches[outputName] = outputData;
        
        // Add to main output for backward compatibility
        mainOutput = mainOutput.concat(outputData);
      });

      return {
        main: mainOutput,
        branches,
        metadata: {
          nodeType: name,
          outputCount: outputs.length,
          hasMultipleBranches: true,
        },
      };
    }

    // Detect if this is a branching node by checking if outputs have named branches (not just "main")
    const hasMultipleBranches = outputs.some((output) => {
      const keys = Object.keys(output);
      return keys.some((key) => key !== 'main');
    });

    // Handle branching nodes (IF, IfElse, Switch, Loop, or any future branch-type nodes)
    if (hasMultipleBranches) {
      const branches: Record<string, any[]> = {};
      let mainOutput: any[] = [];

      // Extract branch data from node format: [{branchName1: [...]}, {branchName2: [...]}]
      outputs.forEach((output) => {
        Object.keys(output).forEach((branchName) => {
          // Initialize branch if it doesn't exist
          if (!branches[branchName]) {
            branches[branchName] = [];
          }
          // Concatenate data (don't overwrite!)
          const branchData = output[branchName] || [];
          branches[branchName] = branches[branchName].concat(branchData);
          
          // Also add to main output for backward compatibility
          mainOutput = mainOutput.concat(branchData);
        });
      });

      return {
        main: mainOutput,
        branches,
        metadata: {
          nodeType: name,
          outputCount: outputs.length,
          hasMultipleBranches: true,
        },
      };
    }

    // Handle standard nodes with main output: [{main: [{json: data}]}]
    const mainOutput: any[] = [];
    outputs.forEach((output) => {
      if (output.main) {
        mainOutput.push(...output.main);
      }
    });

    return {
      main: mainOutput,
      metadata: {
        nodeType: name,
        outputCount: outputs.length,
        hasMultipleBranches: false,
      },
    };
  }

  /**
   * Pre-validate node definition before database operations
   */
  private preValidateNodeDefinition(nodeDefinition: NodeDefinition): { valid: boolean; error?: string } {
    // Check required fields exist and are correct type
    if (!nodeDefinition.name || typeof nodeDefinition.name !== 'string') {
      return { valid: false, error: 'Node name is required and must be a string' };
    }

    if (!nodeDefinition.displayName || typeof nodeDefinition.displayName !== 'string') {
      return { valid: false, error: 'Node displayName is required and must be a string' };
    }

    if (!nodeDefinition.description || typeof nodeDefinition.description !== 'string') {
      return { valid: false, error: 'Node description is required and must be a string' };
    }

    // Validate array fields
    if (!Array.isArray(nodeDefinition.group)) {
      return { valid: false, error: 'Node group must be an array' };
    }

    if (!Array.isArray(nodeDefinition.inputs)) {
      return { valid: false, error: 'Node inputs must be an array' };
    }

    if (!Array.isArray(nodeDefinition.outputs)) {
      return { valid: false, error: 'Node outputs must be an array' };
    }

    // Validate properties is array or function
    if (nodeDefinition.properties && 
        !Array.isArray(nodeDefinition.properties) && 
        typeof nodeDefinition.properties !== 'function') {
      return { valid: false, error: 'Node properties must be an array or function' };
    }

    return { valid: true };
  }

  /**
   * Register a new node type
   */
  async registerNode(
    nodeDefinition: NodeDefinition,
    isCore: boolean = false,
    options?: WorkspaceQueryOptions
  ): Promise<NodeRegistrationResult> {
    const name = nodeDefinition?.name || 'unknown';
    const nodeDisplayName = nodeDefinition?.displayName || 'unknown';
    
    try {
      // Pre-validate node definition before database operations
      const preValidation = this.preValidateNodeDefinition(nodeDefinition);
      if (!preValidation.valid) {
        const errorMsg = preValidation.error || 'Node definition validation failed';
        logger.error('Node definition pre-validation failed', {
          name: name,
          displayName: nodeDisplayName,
          error: errorMsg,
          service: 'node-drop-backend',
        });
        return {
          success: false,
          errors: [errorMsg],
        };
      }

      // Validate node definition
      const validation = this.validateNodeDefinition(nodeDefinition);
      if (!validation.valid) {
        const validationErrors = validation.errors.map((e) => e.message);
        logger.error('Node definition validation failed', {
          name: name,
          displayName: nodeDisplayName,
          errors: validationErrors,
          service: 'node-drop-backend',
        });
        return {
          success: false,
          errors: validationErrors,
        };
      }

      // Resolve properties before saving to database
      let resolvedProperties: NodeProperty[] = [];
      try {
        resolvedProperties = this.resolveProperties(nodeDefinition.properties);
      } catch (propError) {
        const errorMsg = propError instanceof Error ? propError.message : 'Failed to resolve properties';
        logger.error('Failed to resolve node properties', {
          name: name,
          displayName: nodeDisplayName,
          error: errorMsg,
          service: 'node-drop-backend',
        });
        return {
          success: false,
          errors: [`Failed to resolve properties: ${errorMsg}`],
        };
      }

      // Check if node already exists FOR THIS WORKSPACE
      // With composite unique key, we need to check (name, workspaceId)
      let existingNode;
      try {
        existingNode = await db.query.nodeTypes.findFirst({
          where: and(
            eq(nodeTypes.name, name),
            options?.workspaceId 
              ? eq(nodeTypes.workspaceId, options.workspaceId)
              : isNull(nodeTypes.workspaceId)
          ),
        });
      } catch (dbError) {
        const errorMsg = dbError instanceof Error ? dbError.message : 'Database query failed';
        logger.error('Failed to query existing node', {
          name: name,
          displayName: nodeDisplayName,
          error: errorMsg,
          service: 'node-drop-backend',
        });
        return {
          success: false,
          errors: [`Database error: ${errorMsg}`],
        };
      }

      try {
        if (existingNode) {
          // Update existing node for this workspace
          await db
            .update(nodeTypes)
            .set({
              displayName: nodeDefinition.displayName,
              group: nodeDefinition.group,
              version: nodeDefinition.version,
              description: nodeDefinition.description,
              defaults: nodeDefinition.defaults as any,
              inputs: nodeDefinition.inputs,
              outputs: nodeDefinition.outputs,
              inputsConfig: (nodeDefinition as any).inputsConfig as any,
              properties: resolvedProperties as any,
              credentials: (nodeDefinition.credentials as any) || null,
              credentialSelector: (nodeDefinition.credentialSelector as any) || null,
              icon: nodeDefinition.icon || null,
              color: nodeDefinition.color || null,
              style: nodeDefinition.style ?? null,
              outputComponent: nodeDefinition.outputComponent || null,
              category: nodeDefinition.category || null,
              updatedAt: new Date(),
              // Don't update active status on update - preserve user's choice
              // Don't update workspaceId on update - preserve original workspace
            })
            .where(and(
              eq(nodeTypes.name, name),
              options?.workspaceId 
                ? eq(nodeTypes.workspaceId, options.workspaceId)
                : isNull(nodeTypes.workspaceId)
            ));
        } else {
          // Create new node
          await db.insert(nodeTypes).values({
            name: name,
            displayName: nodeDefinition.displayName,
            description: nodeDefinition.description,
            group: nodeDefinition.group,
            version: nodeDefinition.version,
            defaults: nodeDefinition.defaults as any,
            inputs: nodeDefinition.inputs,
            outputs: nodeDefinition.outputs,
            inputsConfig: (nodeDefinition as any).inputsConfig as any,
            properties: resolvedProperties as any,
            credentials: (nodeDefinition.credentials as any) || null,
            credentialSelector: (nodeDefinition.credentialSelector as any) || null,
            icon: nodeDefinition.icon || null,
            color: nodeDefinition.color || null,
            style: nodeDefinition.style ?? null,
            outputComponent: nodeDefinition.outputComponent || null,
            category: nodeDefinition.category || null,
            isCore: isCore,
            active: true,
            workspaceId: options?.workspaceId || null,
          });
        }
      } catch (dbWriteError) {
        const errorMessage = dbWriteError instanceof Error ? dbWriteError.message : String(dbWriteError);
        const errorCode = (dbWriteError as any)?.code;
        const errorDetail = (dbWriteError as any)?.detail;
        
        // Provide more specific error messages for common database errors
        let userFriendlyError = errorMessage;
        if (errorCode === '23505') {
          // Unique constraint violation
          userFriendlyError = `Node with name '${name}' already exists`;
        } else if (errorCode === '23502') {
          // Not null constraint violation
          userFriendlyError = `Missing required field: ${errorDetail || 'unknown'}`;
        } else if (errorCode === '23503') {
          // Foreign key constraint violation
          userFriendlyError = `Invalid reference: ${errorDetail || 'unknown'}`;
        }
        
        logger.error('Failed to write node to database', {
          name: name,
          displayName: nodeDisplayName,
          errorMessage,
          errorCode,
          errorDetail,
          userFriendlyError,
          service: 'node-drop-backend',
        });
        
        return {
          success: false,
          errors: [`Database error: ${userFriendlyError}`],
        };
      }

      // Store in memory registry with workspace context
      this.nodeRegistry.set(nodeDefinition.name, {
        definition: nodeDefinition,
        isCore: isCore,
        workspaceId: options?.workspaceId || null
      });

      // Note: Embeddings are generated separately via `bun run nodes:index` command
      // This keeps server startup fast and avoids loading the embedding model

      return {
        success: true,
        name: name,
      };
    } catch (error) {
      // Catch-all for unexpected errors
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorStack = error instanceof Error ? error.stack : undefined;
      const errorName = error instanceof Error ? error.name : typeof error;
      
      logger.error('Unexpected error during node registration', {
        name: name,
        displayName: nodeDisplayName,
        errorMessage,
        errorName,
        errorStack,
        service: 'node-drop-backend',
      });
      
      return {
        success: false,
        errors: [
          `Unexpected error: ${errorMessage}`,
        ],
      };
    }
  }

  /**
   * Unregister a node type (sets inactive in database)
   * With composite unique key, we need workspace context
   */
  async unregisterNode(nodeType: string, options?: WorkspaceQueryOptions): Promise<void> {
    try {
      await db
        .update(nodeTypes)
        .set({ active: false, updatedAt: new Date() })
        .where(and(
          eq(nodeTypes.name, nodeType),
          options?.workspaceId 
            ? eq(nodeTypes.workspaceId, options.workspaceId)
            : isNull(nodeTypes.workspaceId)
        ));

      // Only remove from registry if it's a core node (no workspace)
      if (!options?.workspaceId) {
        this.nodeRegistry.delete(nodeType);
      }
      
      logger.info(`Node type unregistered: ${nodeType}`, { workspaceId: options?.workspaceId });
    } catch (error) {
      logger.error('Failed to unregister node', { error, nodeType });
      throw new Error(
        `Failed to unregister node: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Unload a node type from memory only (for package deletion)
   */
  async unloadNodeFromMemory(nodeType: string): Promise<void> {
    try {
      this.nodeRegistry.delete(nodeType);
      logger.info(`Node type unloaded from memory: ${nodeType}`);
    } catch (error) {
      logger.error('Failed to unload node from memory', { error, nodeType });
      throw new Error(
        `Failed to unload node from memory: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Get all available node types from in-memory registry (live definitions)
   * Filters by workspace: returns core nodes + workspace-specific nodes
   */
  async getNodeTypes(options?: WorkspaceQueryOptions): Promise<NodeTypeInfo[]> {
    try {
      const nodeTypesFromRegistry: NodeTypeInfo[] = [];

      const installed = options?.workspaceId
        ? await db.query.nodeTypes.findMany({ where: and(eq(nodeTypes.active, true),
            or(eq(nodeTypes.workspaceId, options.workspaceId), isNull(nodeTypes.workspaceId))) })
        : []
      const visible = new Set(installed.map(row => row.name))
      // Filter registry by workspace
      for (const [name, entry] of this.nodeRegistry.entries()) {
        // Include if:
        // 1. It's a core node (isCore = true), OR
        // 2. It belongs to the requested workspace
        const shouldInclude = 
          entry.isCore || (this.official.has(name) && (!options?.workspaceId || visible.has(name))) ||
          (options?.workspaceId && entry.workspaceId === options.workspaceId);
        
        if (shouldInclude) {
          nodeTypesFromRegistry.push({
            name: name,
            displayName: entry.definition.displayName,
            description: entry.definition.description,
            group: entry.definition.group,
            version: entry.definition.version,
            defaults: entry.definition.defaults || {},
            inputs: entry.definition.inputs,
            outputs: entry.definition.outputs,
            inputNames: entry.definition.inputNames,
            outputNames: entry.definition.outputNames,
            serviceInputs: entry.definition.serviceInputs,
            inputsConfig: entry.definition.inputsConfig,
            properties: this.resolveProperties(entry.definition.properties || []),
            credentials: entry.definition.credentials,
            credentialSelector: entry.definition.credentialSelector,
            icon: entry.definition.icon,
            color: entry.definition.color,
            category: entry.definition.category,
            triggerType: entry.definition.triggerType,
            executionCapability:
              entry.definition.executionCapability ||
              this.getExecutionCapability(entry.definition),
            canExecuteIndividually:
              entry.definition.canExecuteIndividually ??
              this.canExecuteIndividually(entry.definition),
            canBeDisabled: entry.definition.canBeDisabled ?? true,
          });
        }
      }

      for (const row of installed) {
        if (row.packageId && row.name.startsWith('community-')) {
          nodeTypesFromRegistry.push({ name: row.name, displayName: row.displayName, description: row.description,
            group: row.group ?? [], version: row.version ?? 1, defaults: {}, inputs: ['main'], outputs: ['main'], properties: [] })
        }
      }

      // If registry is empty, fallback to database with workspace filter
      if (nodeTypesFromRegistry.length === 0) {
        logger.warn('Node registry is empty, falling back to database');
        
        let dbNodeTypes;
        if (options?.workspaceId) {
          // Get core nodes + workspace-specific nodes
          dbNodeTypes = await db.query.nodeTypes.findMany({
            where: and(
              eq(nodeTypes.active, true),
              or(
                eq(nodeTypes.isCore, true),
                eq(nodeTypes.workspaceId, options.workspaceId)
              )
            ),
            orderBy: (t) => t.displayName,
          });
        } else {
          // Only core nodes if no workspace specified
          dbNodeTypes = await db.query.nodeTypes.findMany({
            where: and(
              eq(nodeTypes.active, true),
              eq(nodeTypes.isCore, true)
            ),
            orderBy: (t) => t.displayName,
          });
        }

        return dbNodeTypes.map((node) => ({
          name: node.name,
          displayName: node.displayName,
          description: node.description,
          group: (node.group as string[]) || [],
          version: (node.version as number) || 1,
          defaults: typeof node.defaults === 'object' && node.defaults !== null
            ? (node.defaults as Record<string, any>)
            : {},
          inputs: (node.inputs as string[]) || ['main'],
          outputs: (node.outputs as string[]) || ['main'],
          properties: Array.isArray(node.properties)
            ? (node.properties as unknown as NodeProperty[])
            : [],
          icon: node.icon || undefined,
          color: node.color || undefined,
        }));
      }

      // Sort by display name
      nodeTypesFromRegistry.sort((a, b) =>
        a.displayName.localeCompare(b.displayName)
      );

      return nodeTypesFromRegistry;
    } catch (error) {
      logger.error('Failed to get node types', { error });
      throw new Error(
        `Failed to get node types: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Get raw node definition by type from in-memory registry (synchronous)
   */
  getNodeDefinitionSync(nodeType: string): NodeDefinition | null {
    try {
      const entry = this.nodeRegistry.get(nodeType);
      if (!entry) {
        logger.warn(`Node definition not found in registry: ${nodeType}`, {
          nodeType,
          registrySize: this.nodeRegistry.size,
          availableNodes: Array.from(this.nodeRegistry.keys()).slice(0, 10), // Show first 10
        });
      }
      return entry ? entry.definition : null;
    } catch (error) {
      logger.error(`Failed to get node definition for ${nodeType}`, { error });
      return null;
    }
  }

  /**
   * Get raw node definition by type from in-memory registry (async version)
   */
  async getNodeDefinition(nodeType: string): Promise<NodeDefinition | null> {
    try {
      await this.waitForInitialization();
      const entry = this.nodeRegistry.get(nodeType);
      if (entry) {
        return entry.definition;
      }
      return null;
    } catch (error) {
      logger.error(`Failed to get node definition for ${nodeType}`, { error });
      return null;
    }
  }

  /**
   * Get node schema by type from in-memory registry (live definition)
   */
  async getNodeSchema(nodeType: string, workspaceId?: string): Promise<NodeSchema | null> {
    try {
      await this.waitForInitialization();

      const entry = this.nodeRegistry.get(nodeType);

      if (entry) {
        const nodeDefinition = entry.definition;
        return {
          name: nodeType,
          displayName: nodeDefinition.displayName,
          group: nodeDefinition.group,
          version: nodeDefinition.version,
          description: nodeDefinition.description,
          defaults: nodeDefinition.defaults || {},
          inputs: nodeDefinition.inputs,
          outputs: nodeDefinition.outputs,
          properties: this.resolveProperties(nodeDefinition.properties || []),
          credentials: nodeDefinition.credentials,
          credentialSelector: nodeDefinition.credentialSelector,
          icon: nodeDefinition.icon,
          color: nodeDefinition.color,
          category: nodeDefinition.category,
          inputsConfig: nodeDefinition.inputsConfig,
        };
      }

      // Fallback to database if not found in registry
      logger.warn(
        `Node type ${nodeType} not found in registry, checking database`
      );
      const node = await db.query.nodeTypes.findFirst({
        where: and(
          eq(nodeTypes.name, nodeType),
          workspaceId ? or(eq(nodeTypes.workspaceId, workspaceId), isNull(nodeTypes.workspaceId)) : isNull(nodeTypes.workspaceId),
          eq(nodeTypes.active, true)
        ),
      });

      if (!node) {
        return null;
      }

      return {
        name: node.name,
        displayName: node.displayName,
        group: node.group || [],
        version: node.version || 1,
        description: node.description,
        defaults: node.defaults as Record<string, any>,
        inputs: node.inputs || ['main'],
        outputs: node.outputs || ['main'],
        properties: node.properties as unknown as NodeProperty[],
        icon: node.icon || undefined,
        color: node.color || undefined,
      };
    } catch (error) {
      logger.error('Failed to get node schema', { error, nodeType });
      throw new Error(
        `Failed to get node schema: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Check if a workspace can access a specific node type
   * Core nodes are accessible to all workspaces
   * Workspace-specific nodes only accessible to that workspace
   */
  async canAccessNode(
    nodeType: string,
    workspaceId?: string
  ): Promise<boolean> {
    try {
      if (this.official.has(nodeType) || nodeType.startsWith('community-'))
        return Boolean(await this.installedDefinition(nodeType, workspaceId))
      const entry = this.nodeRegistry.get(nodeType);
      if (entry) {
        // Core nodes are accessible to all
        if (entry.isCore) return true;
        
        // Workspace-specific nodes only accessible to that workspace
        return entry.workspaceId === workspaceId;
      }

      // Fallback to database
      const node = await db.query.nodeTypes.findFirst({
        where: and(eq(nodeTypes.name, nodeType), workspaceId ? or(eq(nodeTypes.workspaceId, workspaceId), isNull(nodeTypes.workspaceId)) : isNull(nodeTypes.workspaceId)),
      });

      if (!node) return false;

      // Core nodes are accessible to all
      if (node.isCore) return true;

      // Workspace-specific nodes only accessible to that workspace
      return node.workspaceId === workspaceId;
    } catch (error) {
      logger.error('Failed to check node access', { error, nodeType, workspaceId });
      return false;
    }
  }

  /**
   * Execute a node securely
   */
  clearExecutionState(executionId: string): void {
    this.secureExecutionService.clearExecutionState(executionId);
  }

  async executeNode(
    nodeType: string,
    parameters: Record<string, any>,
    inputData: NodeInputData,
    credentials?: Record<string, any>,
    executionId?: string,
    userId?: string,
    options?: SecureExecutionOptions,
    workflowId?: string,
    settings?: NodeSettingsConfig,
    nodeOutputs?: Map<string, any>,
    nodeIdToName?: Map<string, string>
  ): Promise<NodeExecutionResult> {
    const execId =
      executionId ||
      `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const executingUserId = userId || 'system';

    try {
      await this.waitForInitialization();

      // Internal service calls must inherit the same workspace as package resolution.
      const workspaceId = options?.workspaceId ?? (workflowId
        ? await this.workflowWorkspace(workflowId) : undefined)
      const nodeDefinition = await this.installedDefinition(nodeType, workspaceId, workflowId)
      if (!nodeDefinition) throw Error('Node type unavailable for this workspace: ' + nodeType)

      const inputValidation =
        this.secureExecutionService.validateInputData(inputData);
      if (!inputValidation.valid) {
        throw new Error(
          `Invalid input data: ${inputValidation.errors.join(', ')}`
        );
      }

      const baseContext = await this.secureExecutionService.createSecureContext(
        parameters,
        inputValidation.sanitizedData!,
        credentials || {},
        executingUserId,
        execId,
        { ...options, workspaceId, nodeType },
        workflowId,
        settings,
        options?.nodeId,
        nodeOutputs,
        nodeIdToName
      );

      const context = Object.create(nodeDefinition);
      Object.assign(context, baseContext);

      context.signal = options?.signal;
      if (nodeType === "nodedrop" || nodeType === "workflow-trigger") context.workspaceId = workspaceId;
      if (nodeType === "code" || nodeType.startsWith("community-")) context.isCancelled = options?.isCancelled;
      context._executionId = execId;
      context._nodeId = options?.nodeId;
      context._serviceNodeId = options?.nodeId;

      try {
        // Fix path to point to backend/official-nodes/utils/serviceLogger
        // NodeService is in src/services/nodes, so we need to go up 3 levels to reach backend root
        const { injectLoggingMethods } = require('../../../official-nodes/utils/serviceLogger');
        injectLoggingMethods(context);
      } catch (error) {
        // Only log if it's not a missing module error, as custom-nodes might not exist in all environments
        if ((error as any).code !== 'MODULE_NOT_FOUND') {
          logger.warn('Failed to inject logging methods into node context', {
            error: error instanceof Error ? error.message : 'Unknown error',
            nodeType,
          });
        } else {
             logger.debug('serviceLogger not found, moving on', { nodeType });
        }
      }

      const runStarted = performance.now();
      const result = await bounded(async signal => {
        context.signal = signal;
        return nodeDefinition.execute.call(context, inputValidation.sanitizedData!);
      }, Math.min(nodeTimeout, options?.timeout ?? nodeTimeout), options?.signal).finally(() => measure("node", performance.now() - runStarted));

      const outputValidation =
        this.secureExecutionService.validateOutputData(result);
      if (!outputValidation.valid) {
        throw new Error(
          `Invalid output data: ${outputValidation.errors.join(', ')}`
        );
      }

      const standardizedOutput = this.standardizeNodeOutput(
        nodeType,
        outputValidation.sanitizedData as NodeOutputData[],
        nodeDefinition
      );

      await this.secureExecutionService.cleanupExecution(execId);

      return {
        success: true,
        data: standardizedOutput,
      };
    } catch (error) {
      // Re-throw ExecutionPauseError - it's not a failure, it's a pause signal
      // Import dynamically to avoid circular dependencies
      const { ExecutionPauseError } = await import('../../errors/ExecutionPauseError');
      if (ExecutionPauseError.isExecutionPauseError(error)) {
        await this.secureExecutionService.cleanupExecution(execId);
        throw error;
      }

      logger.error('Secure node execution failed', {
        error: {
          message: error instanceof Error ? error.message : String(error),
          name: error instanceof Error ? error.name : typeof error,
          stack: error instanceof Error ? error.stack : undefined,
        },
        nodeType,
        parameters,
        executionId: execId,
      });

      await this.secureExecutionService.cleanupExecution(execId);

      if (error instanceof DeadlineError) throw error;
      const continueOnFail = settings?.continueOnFail === true;
      const alwaysOutputData = settings?.alwaysOutputData === true;

      if (continueOnFail && alwaysOutputData) {
        logger.info('Node failed but continueOnFail is enabled - returning error data', {
          nodeType,
          executionId: execId,
        });

        const errorOutput: StandardizedNodeOutput = {
          main: [{
            json: {
              error: error instanceof Error ? error.message : 'Unknown execution error',
              errorDetails: {
                message: error instanceof Error ? error.message : String(error),
                name: error instanceof Error ? error.name : typeof error,
                stack: error instanceof Error ? error.stack : undefined,
              },
            },
          }],
          metadata: {
            nodeType,
            outputCount: 1,
            hasMultipleBranches: false,
          },
        };

        return {
          success: false,
          data: errorOutput,
          error: {
            message:
              error instanceof Error ? error.message : 'Unknown execution error',
            stack: error instanceof Error ? error.stack : undefined,
          },
        };
      }

      return {
        success: false,
        error: {
          message:
            error instanceof Error ? error.message : 'Unknown execution error',
          stack: error instanceof Error ? error.stack : undefined,
        },
      };
    }
  }

  /**
   * Validate node definition
   */
  validateNodeDefinition(definition: NodeDefinition): NodeValidationResult {
    const errors: NodeValidationError[] = [];

    if (!definition.name || typeof definition.name !== 'string') {
      errors.push({
        property: 'name',
        message: 'Node name is required and must be a string',
      });
    }

    if (!definition.displayName || typeof definition.displayName !== 'string') {
      errors.push({
        property: 'displayName',
        message: 'Display name is required and must be a string',
      });
    }

    if (!Array.isArray(definition.group) || definition.group.length === 0) {
      errors.push({
        property: 'group',
        message: 'Group is required and must be a non-empty array',
      });
    }

    if (typeof definition.version !== 'number' || definition.version < 1) {
      errors.push({
        property: 'version',
        message: 'Version is required and must be a positive number',
      });
    }

    if (!definition.description || typeof definition.description !== 'string') {
      errors.push({
        property: 'description',
        message: 'Description is required and must be a string',
      });
    }

    if (!Array.isArray(definition.inputs)) {
      errors.push({ property: 'inputs', message: 'Inputs must be an array' });
    }

    if (!Array.isArray(definition.outputs)) {
      errors.push({ property: 'outputs', message: 'Outputs must be an array' });
    }

    if (
      !definition.properties ||
      (!Array.isArray(definition.properties) &&
        typeof definition.properties !== 'function')
    ) {
      errors.push({
        property: 'properties',
        message:
          'Properties must be an array or a function that returns an array',
      });
    }

    if (typeof definition.execute !== 'function') {
      errors.push({
        property: 'execute',
        message: 'Execute function is required',
      });
    }

    const resolvedProperties = this.resolveProperties(definition.properties);
    if (Array.isArray(resolvedProperties)) {
      resolvedProperties.forEach((prop, index) => {
        const validation = this.validateNodeProperty(prop);
        if (!validation.valid) {
          validation.errors.forEach((error) => {
            errors.push({
              property: `properties[${index}].${error.property}`,
              message: error.message,
              value: error.value,
            });
          });
        }
      });
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Validate node property
   */
  private validateNodeProperty(property: NodeProperty): NodeValidationResult {
    const errors: NodeValidationError[] = [];

    if (!property.displayName || typeof property.displayName !== 'string') {
      errors.push({
        property: 'displayName',
        message: 'Property display name is required',
      });
    }

    if (!property.name || typeof property.name !== 'string') {
      errors.push({ property: 'name', message: 'Property name is required' });
    }

    const validTypes = [
      'string',
      'number',
      'boolean',
      'options',
      'multiOptions',
      'json',
      'dateTime',
      'collection',
      'autocomplete',
      'credential',
      'custom',
      'conditionRow',
      'columnsMap',
      'expression',
    ];
    if (!validTypes.includes(property.type)) {
      errors.push({
        property: 'type',
        message: `Property type must be one of: ${validTypes.join(', ')}`,
        value: property.type,
      });
    }

    if (
      (property.type === 'options' || property.type === 'multiOptions') &&
      !Array.isArray(property.options)
    ) {
      errors.push({
        property: 'options',
        message: 'Options are required for options/multiOptions type',
      });
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Register all built-in nodes to database with embeddings
   * Use this for CLI registration (nodes:register command)
   */
  async registerAllNodes(): Promise<void> {
    const { nodeDiscovery } = await import('../../utils/NodeDiscovery');

    try {
      const builtInNodeInfos = await nodeDiscovery.loadAllNodes();
      // Note: Custom nodes are loaded separately by NodeLoader

      let successCount = 0;
      let failureCount = 0;
      const failedNodes: Array<{ name: string; displayName: string; error: string }> = [];

      for (const nodeInfo of builtInNodeInfos) {
        try {
          const result = await this.registerNode(nodeInfo.definition, true);
          if (!result.success) {
            failureCount++;
            const errorMsg = result.errors?.join('; ') || 'Unknown error';
            failedNodes.push({
              name: nodeInfo.definition.name,
              displayName: nodeInfo.definition.displayName,
              error: errorMsg,
            });
            logger.error(`Error registering built-in node ${nodeInfo.definition.displayName}:`, {
              errors: result.errors,
              name: nodeInfo.definition.name,
              service: 'node-drop-backend',
            });
          } else {
            successCount++;
          }
        } catch (error) {
          failureCount++;
          const errorMsg = error instanceof Error ? error.message : String(error);
          failedNodes.push({
            name: nodeInfo.definition.name,
            displayName: nodeInfo.definition.displayName,
            error: errorMsg,
          });
          logger.error(`Exception registering built-in node ${nodeInfo.definition.displayName}:`, {
            error: {
              message: errorMsg,
              name: error instanceof Error ? error.name : typeof error,
              stack: error instanceof Error ? error.stack : undefined,
            },
            name: nodeInfo.definition.name,
            service: 'node-drop-backend',
          });
        }
      }

      // Log summary
      if (failureCount > 0) {
        logger.warn('Node registration summary', {
          successCount,
          failureCount,
          totalAttempted: successCount + failureCount,
          failedNodes: failedNodes.map(n => ({
            name: n.name,
            displayName: n.displayName,
            error: n.error,
          })),
          service: 'node-drop-backend',
        });
      }
    } catch (error) {
      logger.error('Error during node discovery and registration:', {
        error: {
          message: error instanceof Error ? error.message : String(error),
          name: error instanceof Error ? error.name : typeof error,
          stack: error instanceof Error ? error.stack : undefined,
        },
        service: 'node-drop-backend',
      });
      throw error;
    }
  }

  /**
   * @deprecated Use registerAllNodes() instead
   */
  async registerDiscoveredNodes(): Promise<void> {
    await this.registerAllNodes();
  }

  /**
   * Activate a node type for a specific workspace
   * With composite unique key, we need workspace context
   */
  async activateNode(
    nodeType: string,
    options?: WorkspaceQueryOptions
  ): Promise<{ success: boolean; message: string }> {
    try {
      const existingNode = await db.query.nodeTypes.findFirst({
        where: and(
          eq(nodeTypes.name, nodeType),
          options?.workspaceId 
            ? eq(nodeTypes.workspaceId, options.workspaceId)
            : isNull(nodeTypes.workspaceId)
        ),
      });

      if (!existingNode) {
        return {
          success: false,
          message: `Node type '${nodeType}' not found${options?.workspaceId ? ' in this workspace' : ''}`,
        };
      }

      if (existingNode.active) {
        return {
          success: true,
          message: `Node type '${nodeType}' is already active`,
        };
      }

      await db
        .update(nodeTypes)
        .set({ active: true, updatedAt: new Date() })
        .where(and(
          eq(nodeTypes.name, nodeType),
          options?.workspaceId 
            ? eq(nodeTypes.workspaceId, options.workspaceId)
            : isNull(nodeTypes.workspaceId)
        ));

      logger.info('Node type activated', { nodeType, workspaceId: options?.workspaceId });
      return {
        success: true,
        message: `Node type '${nodeType}' activated successfully`,
      };
    } catch (error) {
      logger.error('Failed to activate node type', { error, nodeType });
      return {
        success: false,
        message: `Failed to activate node type: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }

  /**
   * Deactivate a node type for a specific workspace
   * With composite unique key, we need workspace context
   */
  async deactivateNode(
    nodeType: string,
    options?: WorkspaceQueryOptions
  ): Promise<{ success: boolean; message: string }> {
    try {
      const existingNode = await db.query.nodeTypes.findFirst({
        where: and(
          eq(nodeTypes.name, nodeType),
          options?.workspaceId 
            ? eq(nodeTypes.workspaceId, options.workspaceId)
            : isNull(nodeTypes.workspaceId)
        ),
      });

      if (!existingNode) {
        return {
          success: false,
          message: `Node type '${nodeType}' not found${options?.workspaceId ? ' in this workspace' : ''}`,
        };
      }

      if (!existingNode.active) {
        return {
          success: true,
          message: `Node type '${nodeType}' is already inactive`,
        };
      }

      await db
        .update(nodeTypes)
        .set({ active: false, updatedAt: new Date() })
        .where(and(
          eq(nodeTypes.name, nodeType),
          options?.workspaceId 
            ? eq(nodeTypes.workspaceId, options.workspaceId)
            : isNull(nodeTypes.workspaceId)
        ));

      logger.info('Node type deactivated', { nodeType, workspaceId: options?.workspaceId });
      return {
        success: true,
        message: `Node type '${nodeType}' deactivated successfully`,
      };
    } catch (error) {
      logger.error('Failed to deactivate node type', { error, nodeType });
      return {
        success: false,
        message: `Failed to deactivate node type: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }

  /**
   * Get all active node types
   */
  async getActiveNodes(): Promise<
    Array<{
      name: string;
      displayName: string;
      group: string[];
      description: string;
    }>
  > {
    try {
      const nodes = await db.query.nodeTypes.findMany({
        where: eq(nodeTypes.active, true),
        columns: {
          name: true,
          displayName: true,
          group: true,
          description: true,
        },
        orderBy: (t) => t.displayName,
      });

      return nodes.map((node) => ({
        name: node.name,
        displayName: node.displayName,
        group: (node.group as string[]) || [],
        description: node.description,
      }));
    } catch (error) {
      logger.error('Failed to get active nodes', { error });
      return [];
    }
  }

  /**
   * Get all node types with their activation status
   */
  async getNodesWithStatus(): Promise<
    Array<{
      name: string;
      displayName: string;
      active: boolean;
      group: string[];
      description: string;
    }>
  > {
    try {
      const nodes = await db.query.nodeTypes.findMany({
        columns: {
          name: true,
          displayName: true,
          active: true,
          group: true,
          description: true,
        },
        orderBy: (t) => [t.active, t.displayName],
      });

      return nodes.map((node) => ({
        name: node.name,
        displayName: node.displayName,
        active: (node.active as boolean) || false,
        group: (node.group as string[]) || [],
        description: node.description,
      }));
    } catch (error) {
      logger.error('Failed to get nodes with status', { error });
      return [];
    }
  }

  /**
   * Bulk activate/deactivate nodes
   */
  async bulkUpdateNodeStatus(
    nodeTypeIds: string[],
    active: boolean
  ): Promise<{ success: boolean; message: string; updated: number }> {
    try {
      const result = await db
        .update(nodeTypes)
        .set({
          active,
          updatedAt: new Date(),
        })
        .where(inArray(nodeTypes.name, nodeTypeIds));

      const action = active ? 'activated' : 'deactivated';
      const updatedCount = result.rowCount || 0;
      logger.info(`Bulk ${action} node types`, {
        nodeTypeIds,
        count: updatedCount,
      });

      return {
        success: true,
        message: `Successfully ${action} ${updatedCount} node(s)`,
        updated: updatedCount,
      };
    } catch (error) {
      logger.error('Failed to bulk update node status', {
        error,
        nodeTypeIds,
        active,
      });
      return {
        success: false,
        message: `Failed to update node status: ${error instanceof Error ? error.message : 'Unknown error'}`,
        updated: 0,
      };
    }
  }

  /**
   * Determine execution capability based on category
   */
  private getExecutionCapability(
    nodeDefinition: NodeDefinition
  ): 'trigger' | 'action' | 'transform' | 'condition' {
    if (nodeDefinition.category) {
      switch (nodeDefinition.category) {
        case 'trigger':
          return 'trigger';
        case 'condition':
          return 'condition';
        case 'transform':
          return 'transform';
        case 'action':
        case 'service':
        case 'tool':
        default:
          return 'action';
      }
    }

    const group = nodeDefinition.group;
    if (group.includes('trigger')) {
      return 'trigger';
    } else if (group.includes('condition')) {
      return 'condition';
    } else if (group.includes('transform')) {
      return 'transform';
    } else {
      return 'action';
    }
  }

  /**
   * Determine if node can execute individually
   */
  private canExecuteIndividually(nodeDefinition: NodeDefinition): boolean {
    if (nodeDefinition.category) {
      return nodeDefinition.category === 'trigger';
    }
    
    return nodeDefinition.group.includes('trigger');
  }

  /**
   * Refresh and register custom nodes from the custom-nodes directory
   */
  async refreshCustomNodes() {
    const loader = global.nodeLoader
    if (!loader) throw Error('Node catalog is unavailable')
    await loader.initialize()
    const registered = loader.getCatalog().reduce((n, pkg) => n + pkg.definitions.length, 0)
    return { success: true, message: 'Refreshed official catalog', registered }
  }

  async reloadAllNodes() {
    const { nodeDiscovery } = await import('../../utils/NodeDiscovery')
    const builtIns = await nodeDiscovery.loadAllNodes()
    await this.refreshCustomNodes()
    for (const { definition } of builtIns) {
      this.nodeRegistry.set(definition.name, { definition, isCore: true, workspaceId: null })
    }
    return { success: true, message: 'Reloaded node catalog', loaded: this.nodeRegistry.size }
  }

  async loadNodeOptions(
    nodeType: string,
    method: string,
    parameters: Record<string, any> = {},
    credentials: Record<string, any> = {},
    actor?: { userId: string; workspaceId: string }
  ): Promise<{
    success: boolean;
    data?: Array<{ name: string; value: any; description?: string }>;
    error?: { message: string };
  }> {
    try {
      const entry = this.nodeRegistry.get(nodeType);

      if (!entry) {
        return {
          success: false,
          error: { message: `Node type '${nodeType}' not found` },
        };
      }

      const nodeDefinition = entry.definition;

      if (
        !nodeDefinition.loadOptions ||
        typeof nodeDefinition.loadOptions !== 'object'
      ) {
        return {
          success: false,
          error: {
            message: `Node '${nodeType}' does not support dynamic options loading`,
          },
        };
      }

      const loadOptionsMethod = (nodeDefinition.loadOptions as any)[method];
      if (typeof loadOptionsMethod !== 'function') {
        return {
          success: false,
          error: {
            message: `Load options method '${method}' not found for node '${nodeType}'`,
          },
        };
      }

      const credentialTypeMap: Record<string, string> = {};
      if (nodeDefinition.properties) {
        const properties =
          typeof nodeDefinition.properties === 'function'
            ? nodeDefinition.properties()
            : nodeDefinition.properties;

        for (const property of properties) {
          if (
            property.type === 'credential' &&
            property.allowedTypes &&
            property.allowedTypes.length > 0
          ) {
            credentialTypeMap[property.name] = property.allowedTypes[0];
          }
        }
      }

      const context: any = {
        getNodeParameter: (paramName: string) => {
          return parameters[paramName];
        },
        getCredentials: async (credentialType: string) => {
          const credentialService = global.credentialService;
          if (!credentialService) {
            throw new Error('Credential service not initialized');
          }

          if (!actor?.userId || !actor.workspaceId) throw new Error("Workspace context required");
          let credentialId = credentials[credentialType];

          if (!credentialId) {
            for (const [fieldName, mappedType] of Object.entries(
              credentialTypeMap
            )) {
              if (mappedType === credentialType && credentials[fieldName]) {
                credentialId = credentials[fieldName];
                break;
              }
            }
          }

          if (!credentialId) {
            for (const [_fieldName, value] of Object.entries(credentials)) {
              if (value && (typeof value === 'string' || typeof value === 'number')) {
                try {
                  const credential = await credentialService.getCredential(String(value), actor.userId, { workspaceId: actor.workspaceId });
                  if (credential && credential.type === credentialType) {
                    credentialId = value;
                    break;
                  }
                } catch {
                  // Continue checking other fields
                }
              }
            }
          }

          if (credentialId) {
            if (
              typeof credentialId === 'string' ||
              typeof credentialId === 'number'
            ) {
              const credential = await credentialService.getCredential(
                String(credentialId), actor.userId, { workspaceId: actor.workspaceId }
              );
              if (!credential || credential.type !== credentialType) throw new Error("Credential unavailable");
              assertGoogleNode(nodeType, credentialType, credential.data)
              assertAppNode(nodeType, credentialType, credential.data)
              return credential.data;
            }
            return credentialId;
          }

          return null;
        },
        logger: {
          info: (message: string, data?: any) => logger.info(message, data),
          error: (message: string, data?: any) => logger.error(message, data),
          warn: (message: string, data?: any) => logger.warn(message, data),
          debug: (message: string, data?: any) => logger.debug(message, data),
        },
      };

      const options = await loadOptionsMethod.call(context);

      if (!Array.isArray(options)) {
        return {
          success: false,
          error: {
            message: `Load options method '${method}' did not return an array`,
          },
        };
      }

      return {
        success: true,
        data: options,
      };
    } catch (error) {
      logger.error(
        `Failed to load options for node '${nodeType}', method '${method}'`,
        { error }
      );
      return {
        success: false,
        error: {
          message:
            error instanceof Error
              ? error.message
              : 'Unknown error loading options',
        },
      };
    }
  }
}
