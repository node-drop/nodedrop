/**
 * WorkflowEnvironmentService Factory
 * 
 * This file provides the WorkflowEnvironmentService implementation using Drizzle ORM.
 */

import { WorkflowEnvironmentServiceDrizzle } from './WorkflowEnvironmentService.drizzle';

/**
 * Factory function to get WorkflowEnvironmentService instance
 * Uses Drizzle ORM implementation
 */
export function getWorkflowEnvironmentService(workspaceId: string): WorkflowEnvironmentServiceDrizzle {
  return new WorkflowEnvironmentServiceDrizzle(workspaceId);
}

export { WorkflowEnvironmentServiceDrizzle };

// Backward compatibility: export as WorkflowEnvironmentService
export { WorkflowEnvironmentServiceDrizzle as WorkflowEnvironmentService };
