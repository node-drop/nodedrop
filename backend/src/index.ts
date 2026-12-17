import { measure } from "./utils/timings";
import { randomUUID } from "node:crypto";
import { trace } from "./utils/diagnostics";
import { redisConnection } from "./config/execution";
/**
 * Main Entry Point - Node Drop Backend
 */
import "dotenv/config";
import { startOperations } from "./services/Operations";
import { startMetrics } from "./services/OperationalMetrics";
import "./config/production";
import { expireAudit } from "./services/WorkspaceAudit";
import { sql } from "drizzle-orm";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { cloud } from "./cloud/domains";
import { cloudRouting } from "./cloud/routing";
import helmet from "helmet";
import path from "path";
import { createServer } from "http";

// Database
import { db, disconnectDatabase } from "./db/client";

// Services
import { NodeLoader, NodeService } from "./services";
import { getCredentialService } from "./services/CredentialService.factory";
import { ErrorTriggerService } from "./services/ErrorTriggerService";
import { ExecutionEventBridge } from "./services/execution/ExecutionEventBridge";
import ExecutionHistoryService from "./services/execution/ExecutionHistoryService";
import { ExecutionListenerManager } from "./services/execution/ExecutionListenerManager";
import { ExecutionQueueService } from "./services/execution/ExecutionQueueService";
import { getExecutionServiceInstance } from "./services/execution/ExecutionService.factory";
import { ExecutionWorker } from "./services/execution/ExecutionWorker";
import { RealtimeExecutionEngine } from "./services/execution/RealtimeExecutionEngine";
import { WaitJobManager, setWaitJobManager } from "./services/execution/WaitJobManager";
import { ScheduleJobManager } from "./scheduled-jobs/ScheduleJobManager";
import { SocketService } from "./services/SocketService";
import { workflowService } from "./services/WorkflowService";

// Startup modules
import { initializeNodeSystems } from "./startup";
import { createHttpApp } from "./startup/http-app";
import { registerExecutionEventHandlers } from "./startup/eventHandlers";
import { initializeServices } from "./startup/services";

// Middleware
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { webhookBodyParser } from "./middleware/webhookBodyParser";

// Routes
import { setupRoutes } from "./routes";

// API Documentation
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger";

// Utils
import { logger } from "./utils/logger";

// ============================================================================
// Server Setup
// ============================================================================

const app = await createHttpApp(process.env.TRUSTED_PROXY_HOST);
const pruneAudit = () => expireAudit().catch(() => logger.error("Audit retention cleanup failed"));
setInterval(pruneAudit, 60_000).unref();
const httpServer = createServer(app);
const PORT = process.env.PORT || 5678;

// Server timeouts
httpServer.timeout = 300000; // 5 minutes
httpServer.keepAliveTimeout = 65000;
httpServer.headersTimeout = 66000;

// ============================================================================
// Initialize Core Services
// ============================================================================

const nodeService = new NodeService();
const credentialService = getCredentialService();

// Register core credentials
try {
  credentialService.registerCoreCredentials();
  logger.info("✅ Core credentials registered");
} catch (error) {
  logger.error("❌ Failed to register core credentials", { error });
}

// Initialize OAuth providers
try {
  const { initializeOAuthProviders } = require("./oauth");
  initializeOAuthProviders();
  logger.info("✅ OAuth providers initialized");
} catch (error) {
  logger.error("❌ Failed to initialize OAuth providers", { error });
}

const nodeLoader = new NodeLoader(nodeService as any, credentialService as any);
const socketService = new SocketService(httpServer);
const executionHistoryService = new ExecutionHistoryService();
const executionService = getExecutionServiceInstance(nodeService);
const realtimeExecutionEngine = executionService.realtimeEngine;
const executionListenerManager = new ExecutionListenerManager(realtimeExecutionEngine);
const errorTriggerService = new ErrorTriggerService();

const redisConfig = redisConnection();

const scheduleJobManager = new ScheduleJobManager(db as any, executionService, { redis: redisConfig });
const waitJobManager = new WaitJobManager(db as any, redisConfig);
setWaitJobManager(waitJobManager);

// Register event handlers
registerExecutionEventHandlers(realtimeExecutionEngine, socketService, errorTriggerService);

// ============================================================================
// Global Service References
// ============================================================================

declare global {
  var socketService: SocketService;
  var nodeLoader: NodeLoader;
  var nodeService: NodeService;
  var credentialService: any;
  var executionService: any;
  var realtimeExecutionEngine: RealtimeExecutionEngine;
  var executionListenerManager: ExecutionListenerManager;
  var errorTriggerService: ErrorTriggerService;
  var workflowService: any;
  var scheduleJobManager: ScheduleJobManager;
  var waitJobManager: WaitJobManager;
  var triggerService: any;
  var executionEventBridge: ExecutionEventBridge;
  var executionQueueService: ExecutionQueueService;
  var executionWorker: ExecutionWorker;
  var db: any;
}

global.socketService = socketService;
global.nodeLoader = nodeLoader;
global.nodeService = nodeService;
global.credentialService = credentialService as any;
global.executionService = executionService;
global.realtimeExecutionEngine = realtimeExecutionEngine;
global.executionListenerManager = executionListenerManager;
global.errorTriggerService = errorTriggerService;
global.workflowService = workflowService;
global.scheduleJobManager = scheduleJobManager;
global.waitJobManager = waitJobManager;
global.db = db;

// ============================================================================
// Middleware
// ============================================================================

let draining = false;
let activeRequests = 0;
app.use(helmet());
app.use((_req, res, next) => {
  if (draining) {
    res.setHeader("Connection", "close");
    res.setHeader("Retry-After", "5");
    res.status(503).json({ status: "draining" });
    return;
  }
  activeRequests++;
  res.once("close", () => { activeRequests--; });
  next();
});
app.use((req, res, next) => {
  const requestId = randomUUID();
  res.setHeader("X-Request-Id", requestId);
  const started = performance.now();
  res.once("close", () => trace.run({ requestId }, () => {
    if (req.originalUrl.startsWith("/webhook/")) measure("webhook", performance.now() - started);
    if (req.method === "POST" && req.originalUrl.split("?")[0] === "/api/executions") measure("acceptance", performance.now() - started);
    // Use the Express route pattern. Literal request paths may contain webhook tokens.
    const path = typeof req.route?.path === "string" ? req.route.path : "unmatched";
    logger.http({ method: req.method, path, status: res.writableFinished ? res.statusCode : 499,
      duration: Math.round(performance.now() - started) });
  }));
  trace.run({ requestId }, next);
});
if (cloud) {
  app.use(cookieParser());
  app.post("/api/billing/webhook", express.raw({ type: "application/json", limit: "512kb" }));
  app.post("/cloud/accept", express.urlencoded({ extended: false, limit: "1kb" }));
  app.use((req, res, next) => { cloudRouting(req, res, next).catch(next); });
}

// CORS configuration
const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((o) => o.trim())
  : [
      process.env.FRONTEND_URL || "http://localhost:3000",
      "http://localhost:8080",
      "http://localhost:8081",
      "http://localhost:9000",
      "http://127.0.0.1:8080",
      "http://127.0.0.1:8081",
      "http://127.0.0.1:9000",
    ];

const corsOriginFunction = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (!origin) return callback(null, true);
  if (corsOrigins.includes(origin)) return callback(null, true);
  if (process.env.NODE_ENV !== "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return callback(null, true);
  logger.warn(`CORS: Rejected origin: ${origin}`);
  return callback(new Error("Not allowed by CORS"), false);
};

app.use((req, res, next) => {
  if (cloud || req.path.startsWith("/webhook")) return next();
  cors({
    origin: corsOriginFunction,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept", "x-workspace-id", "Idempotency-Key"],
    exposedHeaders: ["X-Request-Id", "Content-Length", "Retry-After", "X-Retry-After"],
    preflightContinue: false,
    optionsSuccessStatus: 204,
  })(req, res, next);
});

app.use(compression());
if (!cloud) app.use(cookieParser());
app.use("/webhook", webhookBodyParser);
app.use(
  express.json({
    limit: "10mb",
    verify: (req: any, res, buf) => {
      if (req.originalUrl?.startsWith("/webhook")) {
        req.rawBody = buf;
        req.rawBodyString = buf.toString("utf-8");
      }
    },
  })
);
app.use(express.urlencoded({ extended: true }));


// ============================================================================
// Routes
// ============================================================================

/**
 * @swagger
 * /health:
 *   get:
 *     summary: Health check
 *     description: Check system health and service status
 *     tags: [System]
 *     responses:
 *       200:
 *         description: System health status
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/HealthCheckResponse'
 *       500:
 *         description: Health check failed
 */
let startupComplete = false;
app.get("/livez", (_req, res) => { res.json({ status: "alive" }); });
app.get(["/health", "/readyz"], async (req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    const nodes = await nodeService.getNodeTypes();
    const coreCount = nodeService.getCoreNodeCount();
    let queueStats = null;
    let dedicatedWorkers: number | null = null;
    let queueStatus = "not_initialized";

    if (global.executionQueueService?.isConnected()) {
      try {
        queueStats = await global.executionQueueService.getQueueStats();
        if (process.env.WORKER_MODE === "api-only") {
          dedicatedWorkers = await global.executionQueueService.dedicatedWorkerCount();
        }
        queueStatus = "ok";
      } catch {
        queueStatus = "error";
      }
    }

    const workerStatus = global.executionWorker?.getStatus() || null;
    const adapterStatus = socketService.getAdapterStatus();
    const listenerStats = executionListenerManager.getStats();

    let overallStatus = "ok";
    if (!startupComplete || coreCount === 0 || nodes.length === 0 || queueStatus !== "ok" || (process.env.WORKER_MODE !== "api-only" && !workerStatus?.isRunning)) overallStatus = "degraded";
    if (adapterStatus.enabled && !adapterStatus.connected) overallStatus = "degraded";
    if (listenerStats.totalListeners > 500) overallStatus = "degraded";

    res.status(overallStatus === "ok" ? 200 : 503).json({
      status: overallStatus,
      timestamp: new Date().toISOString(),
      service: "node-drop-backend",
      version: process.env.APP_VERSION || "unknown",
      revision: process.env.GIT_SHA || "unknown",
      websocket: {
        connected_users: socketService.getConnectedUsersCount(),
        adapter: adapterStatus,
      },
      nodes: { registered_count: nodes.length, core_count: coreCount, status: coreCount > 0 && nodes.length > 0 ? "ok" : "no_nodes_registered" },
      queue: { status: queueStatus, stats: queueStats },
      dedicatedWorkers,
      worker: workerStatus
        ? {
            status: workerStatus.isRunning ? "running" : "stopped",
            activeJobs: workerStatus.activeJobs,
            concurrency: workerStatus.concurrency,
            processedJobs: workerStatus.processedJobs,
            failedJobs: workerStatus.failedJobs,
          }
        : null,
      listeners: listenerStats,
    });
  } catch {
    res.status(503).json({ status: "error", error: "Health check failed" });
  }
});

// API info
app.get("/api", (req, res) => {
  res.json({
    message: "Node Drop Backend API",
    version: "1.0.0",
    health: "/health",
    documentation: "/api-docs",
  });
});

// API Documentation
// Serve Swagger UI at /api-docs
app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: "NodeDrop API Documentation",
    customfavIcon: "/favicon.ico",
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true,
      tryItOutEnabled: true,
    },
  })
);

// Serve OpenAPI spec as JSON
app.get("/api-docs.json", (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.send(swaggerSpec);
});

// Setup all API routes
setupRoutes(app);

// Static files (frontend)
const publicPath = path.join(__dirname, "..", "public");
app.use(
  express.static(publicPath, {
    maxAge: "1y",
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith("index.html")) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      }
    },
  })
);

// SPA fallback
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api") || req.path.startsWith("/webhook") || req.path.startsWith("/health")) {
    return next();
  }
  res.sendFile(path.join(publicPath, "index.html"), (err) => {
    if (err) next();
  });
});

// Error handlers
app.use(notFoundHandler);
app.use(errorHandler);

// ============================================================================
// Server Start
// ============================================================================

httpServer.listen(PORT, async () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`📊 Health: http://localhost:${PORT}/health`);

  // Initialize node systems (load, register, embeddings)
  await initializeNodeSystems(nodeService, nodeLoader);

  // Initialize all other services
  await initializeServices({
    nodeService,
    socketService,
    executionService,
    executionHistoryService,
    errorTriggerService,
    scheduleJobManager,
    waitJobManager,
    realtimeExecutionEngine,
  });
  startupComplete = true;
  startMetrics("api");
  startOperations();
});

// ============================================================================
// Memory Monitoring
// ============================================================================

setInterval(() => {
  const usage = process.memoryUsage();
  const heapUsedMB = Math.round(usage.heapUsed / 1024 / 1024);

  if (heapUsedMB > 1024) {
    logger.warn(`⚠️ High memory usage: ${heapUsedMB}MB`);
    if (global.gc) global.gc();
  }
}, 30000);

// ============================================================================
// Graceful Shutdown
// ============================================================================

async function shutdown(signal: string) {
  if (draining) return;
  draining = true;
  socketService.beginDrain();
  startupComplete = false;
  logger.info("API draining", { signal });
  setTimeout(() => {
    logger.error("API drain exceeded 45 seconds");
    process.exit(1);
  }, 45000).unref();

  try {
    // Keep database, queue, event handlers and node implementations available
    // while accepted requests and active executions finish.
    const producers = Promise.all([scheduleJobManager.shutdown(), waitJobManager.shutdown()]);
    const consumer = global.executionWorker?.stop();
    await Promise.all([producers, consumer]);
    while (activeRequests > 0) await new Promise(resolve => setTimeout(resolve, 50));
    realtimeExecutionEngine.beginDrain();
    while (realtimeExecutionEngine.hasRunningExecutions()) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    if (global.executionEventBridge) await global.executionEventBridge.stop();
    executionListenerManager.cleanupAll();
    realtimeExecutionEngine.removeAllListeners();
    await socketService.shutdown();
    if (global.executionQueueService) await global.executionQueueService.shutdown();
    await nodeLoader.cleanup();
    const { drainConnectionPool } = await import("./db/client");
    await drainConnectionPool(5000);
    await disconnectDatabase();
    logger.info("Server closed");
    process.exit(0);
  } catch {
    logger.error("API shutdown failed");
    process.exit(1);
  }
}

process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
process.once("SIGINT", () => { void shutdown("SIGINT"); });

export { app };
export default app;
