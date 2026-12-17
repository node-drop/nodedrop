/**
 * ExecutionService Factory
 * 
 * This file provides the ExecutionService implementation using Drizzle ORM.
 */

import { ExecutionServiceDrizzle } from './ExecutionService.drizzle';
import { logger } from '../../utils/logger';
import { NodeService } from '../nodes/NodeService';

// Keep the factory contract in sync with all public methods.
export type IExecutionService = Pick<ExecutionServiceDrizzle, keyof ExecutionServiceDrizzle>;

// Route modules are imported before the API initializes its node registry.
// Never create an execution engine with an empty registry during module loading.
let serviceInstance: IExecutionService | undefined;

export function getExecutionServiceInstance(nodeService?: NodeService): IExecutionService {
  if (!serviceInstance) {
    if (!nodeService) throw new Error("Execution service has not been initialized");
    logger.debug("Initializing Drizzle ExecutionService");
    serviceInstance = new ExecutionServiceDrizzle(nodeService);
  }
  return serviceInstance;
}

export { ExecutionServiceDrizzle };
