// Node system type definitions
// Re-exports shared types from @nodedrop/types and defines backend-specific types

import { NodeSettingsConfig } from "./settings.types";

// =============================================================================
// Re-export shared types from @nodedrop/types
// =============================================================================
export {
  // Built-in node types enum
  BuiltInNodeTypes
} from "@nodedrop/types";

// Re-export type-only exports
export type {
  CredentialAuthentication,
  CredentialDefinition,
  // Credential types
  CredentialSelectorConfig, ExecutionCapability,
  // Node category and capability types
  Category, NodeDisplayOptions,
  // Node definition types (excluding execute function - backend adds that)
  NodeHooks,
  // Node input/output configuration types
  NodeInputConfig, NodeProperty, NodePropertyOption,
  // Node property types
  NodePropertyType,
  // Node registration types
  NodeRegistrationResult, NodeSchema, NodeSettings, NodeTypeInfo, NodeTypeOptions,
  // Node validation types
  NodeValidationError,
  NodeValidationResult, ServiceInput,
  // Re-export TriggerType from workflow types
  TriggerType
} from "@nodedrop/types";

// Import types we need to extend
import type {
  CredentialDefinition,
  CredentialSelectorConfig,
  ExecutionCapability,
  Category,
  NodeHooks,
  NodeInputConfig,
  NodeProperty,
  ServiceInput,
  TriggerType
} from "@nodedrop/types";

// =============================================================================
// Backend-specific types (execution-related)
// =============================================================================

/**
 * Input data structure for node execution
 */
export interface NodeInputData {
  main?: any[][];
  [key: string]: any[][] | undefined;
}

/**
 * Output data structure from node execution
 */
export interface NodeOutputData {
  main?: any[];
  [key: string]: any[] | undefined;
}

/**
 * Standardized node output format for consistent frontend handling
 */
export interface StandardizedNodeOutput {
  main: any[];
  branches?: Record<string, any[]>;
  metadata: {
    nodeType: string;
    outputCount: number;
    hasMultipleBranches: boolean;
  };
}

/**
 * Execution context provided to nodes during execution
 */
export interface NodeExecutionContext {
  workspaceId?: string;
  signal?: AbortSignal;
  isCancelled?: () => boolean | Promise<boolean>;
  // Execution identifiers (for nodes that need to persist state, like Wait)
  executionId?: string;
  workflowId?: string;
  nodeId?: string;
  getNodeParameter(parameterName: string, itemIndex?: number): any;
  getCredentials(type: string): Promise<any>;
  getInputData(inputName?: string): NodeInputData;
  helpers: NodeHelpers;
  logger: NodeLogger;
  settings?: NodeSettingsConfig;
  userId?: string;
  // Utility functions for common node operations
  resolveValue: (value: string | any, item: any) => any;
  resolvePath: (obj: any, path: string) => any;
  extractJsonData: (items: any[]) => any[];
  wrapJsonData: (items: any[]) => any[];
  normalizeInputItems: (items: any[] | any[][]) => any[];
  // State management for stateful nodes (like Loop)
  getNodeState?: () => Record<string, any>;
  setNodeState?: (state: Record<string, any>) => void;
}

/**
 * Helper functions available in node execution context
 */
export interface NodeHelpers {
  request: (options: RequestOptions) => Promise<any>;
  requestWithAuthentication: (
    credentialType: string,
    options: RequestOptions
  ) => Promise<any>;
  returnJsonArray: (jsonData: any[]) => NodeOutputData;
  normalizeItems: (items: any[]) => any[];
}

/**
 * Logger interface for node execution
 */
export interface NodeLogger {
  executionId?: string;
  debug: (message: string, extra?: any) => void;
  info: (message: string, extra?: any) => void;
  warn: (message: string, extra?: any) => void;
  error: (message: string, extra?: any) => void;
}

/**
 * Options for HTTP requests made by nodes
 */
export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  url: string;
  headers?: Record<string, string>;
  body?: any;
  json?: boolean;
  timeout?: number;
  followRedirect?: boolean;
  ignoreHttpStatusErrors?: boolean;
}

/**
 * Node execute function signature
 */
export type NodeExecuteFunction = (
  this: NodeExecutionContext,
  inputData: NodeInputData
) => Promise<NodeOutputData[]>;

/**
 * Result of node execution
 */
export interface NodeExecutionResult {
  success: boolean;
  data?: StandardizedNodeOutput;
  error?: {
    message: string;
    stack?: string;
    httpCode?: number;
  };
}

// =============================================================================
// Backend-specific NodeDefinition (extends shared types with execute function)
// =============================================================================

/**
 * Complete node definition interface for backend
 * This extends the shared NodeDefinition with the execute function
 */
export interface NodeDefinition {

  /** High-level category for organization and execution control */
  category?: Category;
  displayName: string;
  name: string;
  group: string[];
  version: number;
  description: string;
  defaults: Record<string, any>;
  inputs: string[];
  outputs: string[];
  /** Optional names for each input */
  inputNames?: string[];
  /** Optional names for each output */
  outputNames?: string[];
  /** Service connections (rendered at bottom-right with labels) */
  serviceInputs?: ServiceInput[];
  /** Optional input configuration */
  inputsConfig?: Record<string, NodeInputConfig>;
  credentials?: CredentialDefinition[];
  credentialSelector?: CredentialSelectorConfig;
  /** Support both static and dynamic properties */
  properties: NodeProperty[] | (() => NodeProperty[]);
  /** Node execution function - backend specific */
  execute: NodeExecuteFunction;
  /** Node lifecycle hooks */
  hooks?: NodeHooks;
  icon?: string;
  color?: string;
  /** Optional presentation metadata persisted with a node package. */
  style?: Record<string, unknown>;
  /** Optional custom output component identifier */
  outputComponent?: string;
  /** Trigger-specific metadata (only for trigger nodes) */
  triggerType?: TriggerType;
  /** Execution metadata */
  executionCapability?: ExecutionCapability;
  canExecuteIndividually?: boolean;
  canBeDisabled?: boolean;
  /** Dynamic options loading */
  loadOptions?: Record<
    string,
    (
      this: NodeExecutionContext
    ) => Promise<Array<{ name: string; value: any; description?: string }>>
  >;
  /** Custom settings specific to this node type */
  /** Keywords for search and classification */
  keywords?: string[];
  /**
   * AI-specific metadata to help the agent understand and utilize this node
   */
  ai?: NodeAIMetadata;
}

/**
 * Metadata to help AI agents understand and utilize this node effectively
 */
export interface NodeAIMetadata {
  /**
   * Detailed description of the node's functionality, specifically optimized for AI understanding.
   * Should explain *when* and *why* to use this node over others.
   */
  description?: string;

  /**
   * List of specific scenarios or use cases where this node is the best choice.
   * e.g., "Summarizing long articles", "Extracting sentiment from text"
   */
  useCases?: string[];

  /**
   * Constraints or limitations the AI should be aware of.
   * e.g., "Max file size 5MB", "Only supports JSON input"
   */
  limitations?: string[];

  /**
   * Keywords that an AI might associate with this node but aren't part of the name.
   */
  tags?: string[];

  /**
   * strict rules or requirements that the AI must follow when using this node.
   * e.g. "Input must be a valid JSON string", "Always enable memory for chat workflows"
   */
  rules?: string[];

  /**
   * Score (1-10) indicating how complex this node is to configure.
   * 1 = Trivial, 10 = Very Complex (e.g. requires raw code or complex auth)
   * Helps AI prefer simpler nodes when possible.
   */
  complexityScore?: number;

  /**
   * Recommended connections or configurations for this node.
   * Helps the AI proactively suggest next steps.
   */
  recommendations?: {
    /** Suggested nodes to connect to specific inputs */
    inputs?: Record<string, string[]>;
    /** Suggested nodes to connect to specific outputs */
    outputs?: Record<string, string[]>;
  };

  /**
 * Example parameter values for complex parameters.
 * Helps the AI understand the exact structure needed for nested/collection parameters.
 * Key is the parameter name, value is an array of examples with description and value.
 */
parameterExamples?: Record<string, Array<{
  description: string;
  value: any;
}>>;

/**
 * JSON example(s) showing the complete node parameters structure.
 * This is the most direct way to show the AI exactly how to configure this node.
 * Can be a single string or array of examples for different use cases.
 */
jsonExample?: string | string[];
}

