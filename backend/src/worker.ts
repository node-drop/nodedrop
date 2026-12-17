/**
 * Worker Entry Point
 * 
 * This is a dedicated entry point for execution workers.
 * Workers process jobs from the Redis queue without running the HTTP server.
 * 
 * Usage:
 *   npm run start:worker
 *   bun src/worker.ts
 */

import 'dotenv/config';
import { startMetrics } from "./services/OperationalMetrics";
import { randomUUID } from "node:crypto";
import { getExecutionQueueService } from "./services/execution/ExecutionQueueService";
import './config/production';
import { writeFileSync, rmSync, renameSync } from 'node:fs';
import { WaitJobManager, setWaitJobManager } from "./services/execution/WaitJobManager";
import { db, checkDatabaseConnection, disconnectDatabase } from './db/client';
import { getExecutionWorker } from './services/execution/ExecutionWorker';
import { getCredentialService } from './services/CredentialService.factory';
import { NodeLoader, NodeService } from './services';
import { logger } from './utils/logger';

const heartbeatFile = "/tmp/worker-heartbeat";

async function startWorker() {
  rmSync(heartbeatFile, { force: true });
  logger.info('🚀 Starting execution worker...');
  
  try {
    // Check database connection
    const dbConnected = await checkDatabaseConnection();
    if (!dbConnected) {
      throw new Error('Database connection failed');
    }
    logger.info('✅ Database connected');

    // Initialize NodeService
    const nodeService = new NodeService();
    await nodeService.loadBuiltInNodes();
    const credentials = getCredentialService();
    credentials.registerCoreCredentials();
    global.nodeService = nodeService;
    global.credentialService = credentials;
    global.nodeLoader = new NodeLoader(nodeService, credentials);
    await global.nodeLoader.initialize();
    
    const nodeTypes = await nodeService.getNodeTypes();
    if (!nodeTypes.length) throw new Error("No worker nodes registered");
    logger.info(`✅ Loaded ${nodeTypes.length} node types`);

    // Initialize and start worker
    const waits = new WaitJobManager(db, undefined, true);
    setWaitJobManager(waits);
    const worker = getExecutionWorker();
    await worker.initialize(nodeService);
    await worker.start();
    startMetrics("worker");
    
    const status = worker.getStatus();
    logger.info('✅ Worker started successfully', {
      concurrency: status.concurrency,
      isRunning: status.isRunning,
    });

    // Headless liveness, independent of the API HTTP health check.
    const queue = getExecutionQueueService();
    const instance = randomUUID();
    let pending = false;
    const pulse = () => {
      const status = worker.getStatus();
      if (!pending) {
        pending = true;
        void queue.updateWorkerHeartbeat(instance, status.isRunning)
          .catch(() => logger.warn("Worker heartbeat unavailable"))
          .finally(() => { pending = false; });
      }
      if (!status.isRunning) {
        rmSync(heartbeatFile, { force: true });
        return;
      }
      const temporary = heartbeatFile + ".tmp";
      writeFileSync(temporary, JSON.stringify({
        ...status,
        timestamp: Date.now(),
        revision: process.env.GIT_SHA || "unknown",
        version: process.env.APP_VERSION || "unknown",
        workerId: process.env.HOSTNAME || String(process.pid),
      }));
      renameSync(temporary, heartbeatFile);
    };
    pulse();
    const heartbeat = setInterval(pulse, 10000);

    // Graceful shutdown handlers
    let draining = false;
    const shutdown = async (signal: string) => {
      if (draining) return;
      draining = true;
      setTimeout(() => {
        logger.error("Worker drain exceeded 45 seconds. Unfinished jobs require lock recovery.");
        process.exit(1);
      }, 45000).unref();
      logger.info(`${signal} received, shutting down worker gracefully...`);
      
      try {
        clearInterval(heartbeat);
        rmSync(heartbeatFile, { force: true });
        void queue.updateWorkerHeartbeat(instance, false).catch(() => {});
        await worker.stop();
        await waits.shutdown();
        logger.info('✅ Worker stopped');
        
        await disconnectDatabase();
        logger.info('✅ Database disconnected');
        
        process.exit(0);
      } catch (error) {
        logger.error('Error during shutdown:', error);
        process.exit(1);
      }
    };

    process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
    process.once('SIGINT', () => { void shutdown('SIGINT'); });

  } catch (error) {
    logger.error('❌ Failed to start worker:', error);
    process.exit(1);
  }
}

// Start the worker
startWorker().catch((error) => {
  logger.error('Fatal error:', error);
  process.exit(1);
});
