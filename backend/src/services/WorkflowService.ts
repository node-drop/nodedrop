/**
 * WorkflowService Factory
 * 
 * This file provides the WorkflowService implementation using Drizzle ORM.
 */

import { WorkflowServiceDrizzle } from './WorkflowService.drizzle';
import { logger } from '../utils/logger';

import {
  CreateWorkflowRequest,
  UpdateWorkflowRequest,
  WorkflowQueryRequest,
} from "../types/api";






/**
 * Options for workspace-scoped queries
 */
interface WorkspaceQueryOptions {
  workspaceId?: string;
}

// Type definitions for the service interface
export interface IWorkflowService extends Pick<WorkflowServiceDrizzle, "getAllActiveWorkflows" | "getWorkflowById"> {
  createWorkflow(userId: string, data: CreateWorkflowRequest, options?: WorkspaceQueryOptions): Promise<any>;
  getWorkflow(id: string, userId: string, options?: WorkspaceQueryOptions): Promise<any>;
  updateWorkflow(id: string, userId: string, data: UpdateWorkflowRequest, options?: WorkspaceQueryOptions): Promise<any>;
  deleteWorkflow(id: string, userId: string, options?: WorkspaceQueryOptions): Promise<any>;
  listWorkflows(userId: string, query: WorkflowQueryRequest, options?: WorkspaceQueryOptions): Promise<any>;
  searchWorkflows(userId: string, filters: any, options?: WorkspaceQueryOptions): Promise<any>;
  duplicateWorkflow(id: string, userId: string, newName?: string, options?: WorkspaceQueryOptions): Promise<any>;
  getWorkflowStats(userId: string, options?: WorkspaceQueryOptions): Promise<any>;
  bulkUpdateWorkflows(userId: string, workflowIds: string[], updates: Partial<UpdateWorkflowRequest>, workspaceId: string): Promise<any>;
  bulkDeleteWorkflows(userId: string, workflowIds: string[], workspaceId: string): Promise<any>;
  getUpcomingExecutions(workflow: any, limit?: number): Promise<any>;
}

/**
 * Get the WorkflowService implementation (Drizzle ORM)
 */
function getWorkflowService(): IWorkflowService {
  logger.debug('Initializing Drizzle WorkflowService');
  return new WorkflowServiceDrizzle();
}

/**
 * Export the service instance
 */
export const workflowService = getWorkflowService();

// Re-export types from Drizzle implementation
export type {
  WorkflowData,
  WorkflowListItem,
  WorkflowSearchResult,
  WorkflowStats,
} from './WorkflowService.drizzle';

export { WorkflowServiceDrizzle };

// Backward compatibility: export WorkflowService as an alias for WorkflowServiceDrizzle
export { WorkflowServiceDrizzle as WorkflowService };
