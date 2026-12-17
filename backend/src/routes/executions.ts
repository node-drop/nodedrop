import { db } from "../db/client";
import { sql } from "drizzle-orm";
import { claimDispatch } from "../services/execution/DispatchReceipt";
import { authorizedWorkflow } from "../services/execution/ExecutionAccess";
import { queueRequired } from "../config/execution";
import { Response, Router } from "express";
import { requireAuth } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errorHandler";
import { validateParams, validateQuery } from "../middleware/validation";
import {
    WorkspaceRequest,
    requireWorkspace,
    requireWorkspaceRole,
} from "../middleware/workspace";
import { getExecutionServiceInstance } from "../services/execution/ExecutionService.factory";


import { ApiResponse, ExecutionQuerySchema, IdParamSchema, ScheduledExecutionsQuerySchema } from "../types/api";
import { logger } from "../utils/logger";

const router = Router();
const getExecutionService = () => {
  return getExecutionServiceInstance();
};

router.get("/notifications/failures", requireAuth, requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const row = (await db.execute(sql`SELECT enabled FROM failure_subscriptions
      WHERE workspace_id=${req.workspace!.workspaceId} AND user_id=${req.user!.id}`)).rows[0];
    res.set("Cache-Control", "no-store").json({ success: true, data: {
      enabled: row?.enabled === true, configured: Boolean(process.env.SMTP_HOST?.trim()),
    } });
  }));

router.put("/notifications/failures", requireAuth, requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean" || Object.keys(req.body).length !== 1) throw new AppError("Provide enabled only", 400);
    if (enabled && !process.env.SMTP_HOST?.trim()) throw new AppError("Email delivery is unavailable", 503);
    if (enabled && !(await db.execute(sql`SELECT FROM users WHERE id=${req.user!.id} AND email_verified AND active`)).rowCount) {
      throw new AppError("Verify your email address first", 403);
    }
    await db.execute(sql`INSERT INTO failure_subscriptions (workspace_id,user_id,enabled)
      VALUES (${req.workspace!.workspaceId},${req.user!.id},${enabled})
      ON CONFLICT (workspace_id,user_id) DO UPDATE SET enabled=excluded.enabled,changed_at=now()
      WHERE failure_subscriptions.enabled IS DISTINCT FROM excluded.enabled`);
    res.json({ success: true, data: { enabled } });
  }));

/**
 * @swagger
 * /executions:
 *   post:
 *     summary: Execute a workflow
 *     description: Start a new workflow execution or execute a single node
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - workflowId
 *             properties:
 *               workflowId:
 *                 type: string
 *                 description: Workflow ID to execute
 *               triggerData:
 *                 type: object
 *                 description: Input data for the workflow
 *                 additionalProperties: true
 *               options:
 *                 type: object
 *                 description: Execution options
 *               triggerNodeId:
 *                 type: string
 *                 description: Specific trigger node to use
 *               nodeId:
 *                 type: string
 *                 description: Execute single node (optional)
 *               inputData:
 *                 type: object
 *                 description: Input data for single node execution
 *               parameters:
 *                 type: object
 *                 description: Parameters for single node execution
 *               mode:
 *                 type: string
 *                 enum: [workflow, single]
 *                 default: workflow
 *           example:
 *             workflowId: wf_abc123
 *             triggerData:
 *               userId: user_123
 *               email: user@example.com
 *     responses:
 *       201:
 *         description: Execution started
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Execution'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.post(
  "/",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const {
      workflowId,
      triggerData,
      options,
      triggerNodeId,
      workflowData,
      nodeId,
      inputData,
      parameters,
      mode = "workflow",
    } = req.body;
    const workspaceId = req.workspace?.workspaceId;

    if (!workflowId) {
      throw new AppError("Workflow ID is required", 400, "MISSING_WORKFLOW_ID");
    }

    let result;
    let receipt: Awaited<ReturnType<typeof claimDispatch>>;

    // Handle single node execution if nodeId is provided
    if (nodeId) {
      if (!["single", "workflow"].includes(mode)) {
        throw new AppError(
          "Mode must be 'single' or 'workflow'",
          400,
          "INVALID_MODE"
        );
      }

      result = await getExecutionService().executeSingleNode(
        workflowId,
        nodeId,
        req.user!.id,
        inputData,
        parameters,
        mode,
        workflowData,
        { workspaceId }
      );
    } else {
      const key = req.get("Idempotency-Key");
      if (key !== undefined) {
        if (!workspaceId || !await authorizedWorkflow(workflowId, req.user!.id, true, workspaceId)) {
          throw new AppError("Workflow not found", 404);
        }
        receipt = await claimDispatch(["api", workspaceId, req.user!.id, workflowId], key, req.body);
        if (receipt?.previous) {
          res.set("Idempotency-Replayed", "true").status(200).json({ success: true, data: receipt.previous });
          return;
        }
      }
      // Handle regular workflow execution
      result = await getExecutionService().executeWorkflow(
        workflowId,
        req.user!.id,
        triggerData,
        { ...options, workspaceId },
        triggerNodeId, // Pass the specific trigger node ID
        workflowData // Pass the optional workflow data
      );
    }

    if (!result.data?.executionId) {
      await receipt?.reject?.();
      if (queueRequired(options?.useQueue) && !getExecutionService().isQueueAvailable()) {
        throw new AppError("Execution queue temporarily unavailable", 503, "QUEUE_UNAVAILABLE");
      }
      throw new AppError("Execution could not be started", 422, result.error?.code || "EXECUTION_START_FAILED");
    }
    await receipt?.accept?.(result.data.executionId, result.data.status);
    const response: ApiResponse = {
      success: true,
      data: result.data,
      // Include error/warning details if some nodes failed
      ...(result.error && {
        warnings: [
          {
            type: "NODE_FAILURES",
            message: result.error.message,
            details: result.error,
          },
        ],
      }),
    };

    res.status(201).json(response);
  })
);

/**
 * @swagger
 * /executions/scheduled:
 *   get:
 *     summary: Get scheduled executions
 *     description: Retrieve upcoming scheduled workflow executions
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: limit
 *         in: query
 *         description: Number of upcoming executions per workflow
 *         schema:
 *           type: integer
 *           default: 5
 *       - name: workflowId
 *         in: query
 *         description: Filter by specific workflow
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Scheduled executions
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     totalWorkflows:
 *                       type: integer
 *                     scheduledExecutions:
 *                       type: array
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/scheduled",
  requireAuth,
  requireWorkspace,
  validateQuery(ScheduledExecutionsQuerySchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { limit, workflowId } = req.query as unknown as { limit: number; workflowId?: string };
    const workspaceId = req.workspace?.workspaceId;

    // Import WorkflowService
    const { workflowService } = await import("../services/WorkflowService");

    let workflows: any[] = [];

    if (workflowId) {
      // Get specific workflow
      const workflow = await workflowService.getWorkflow(
        workflowId,
        req.user!.id,
        { workspaceId }
      );
      workflows = [workflow];
    } else {
      // Get all workflows (not just active ones) with schedule triggers
      const result = await workflowService.listWorkflows(req.user!.id, { page: 1, limit: 1000, sortOrder: "desc" }, { workspaceId });
      const allWorkflows = result.workflows || [];

      logger.info(`Found ${allWorkflows.length} workflows for user ${req.user!.id}`);

      // Filter workflows that have active schedule triggers
      workflows = allWorkflows.filter((w: { id: string; name: string; triggers?: unknown }) => {
        const triggers = (w.triggers as any[]) || [];
        const hasScheduleTrigger = triggers.some((t) => {
          // If active is undefined, treat as true (for backwards compatibility)
          const isActive = t.active !== undefined ? t.active : true;
          return t.type === "schedule" && isActive;
        });
        if (hasScheduleTrigger) {
          logger.info(`Workflow ${w.id} (${w.name}) has active schedule triggers`);
        }
        return hasScheduleTrigger;
      });

      logger.info(`Filtered to ${workflows.length} workflows with active schedule triggers`);
    }

    // Get upcoming executions for each workflow
    const scheduledExecutions = await Promise.all(
      workflows.map(async (workflow) => {
        try {
          return await workflowService.getUpcomingExecutions(workflow, limit);
        } catch (error) {
          logger.error(
            `Error getting upcoming executions for workflow ${workflow.id}:`,
            error
          );
          return null;
        }
      })
    );

    // Filter out null results and flatten
    const validExecutions = scheduledExecutions.filter((e) => e !== null);

    logger.info(`Returning ${validExecutions.length} workflows with scheduled executions`);

    const response: ApiResponse = {
      success: true,
      data: {
        totalWorkflows: validExecutions.length,
        scheduledExecutions: validExecutions,
      },
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /executions/paused:
 *   get:
 *     summary: Get paused executions
 *     description: Retrieve executions that are currently paused/waiting
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: workflowId
 *         in: query
 *         required: true
 *         description: Workflow ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Paused executions
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     pausedExecutions:
 *                       type: array
 *                     total:
 *                       type: integer
 *       400:
 *         description: Missing workflow ID
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/paused",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { workflowId } = req.query as { workflowId?: string };

    if (!workflowId) {
      throw new AppError("Workflow ID is required", 400, "MISSING_WORKFLOW_ID");
    }

    if (typeof workflowId !== "string" ||
        !await authorizedWorkflow(workflowId, req.user!.id, false, req.workspace!.workspaceId)) {
      throw new AppError("Workflow not found", 404, "WORKFLOW_NOT_FOUND");
    }

    // Import WaitJobManager
    const { getWaitJobManager } = await import("../services/execution/WaitJobManager");
    const waitJobManager = getWaitJobManager();

    if (!waitJobManager) {
      const response: ApiResponse = {
        success: true,
        data: {
          pausedExecutions: [],
          message: "Wait job manager not available",
        },
      };
      return res.json(response);
    }

    // Get pending waits for this workflow
    const pendingWaits = await waitJobManager.getPendingWaitsForWorkflow(workflowId, req.user!.id, req.workspace!.workspaceId);

    // Format the response - include execution state for full restoration
    const pausedExecutions = pendingWaits.map((wait: any) => ({
      executionId: wait.executionId,
      workflowId: wait.workflowId,
      nodeId: wait.nodeId,
      waitId: wait.id,
      waitType: wait.waitType,
      status: wait.status,
      resumeUrl: wait.waitType === 'webhook' 
        ? `${process.env.BACKEND_URL || process.env.BASE_URL || 'http://localhost:4000'}/webhook/wait/${wait.id}/resume`
        : undefined,
      expiresAt: wait.resumeAt?.toISOString(),
      createdAt: wait.createdAt?.toISOString(),
      reason: wait.reason,
      // Include execution state for restoring node visual states
      executionState: wait.executionState,
    }));

    const response: ApiResponse = {
      success: true,
      data: {
        pausedExecutions,
        total: pausedExecutions.length,
      },
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /executions:
 *   get:
 *     summary: List executions
 *     description: Retrieve a paginated list of workflow executions
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - $ref: '#/components/parameters/page'
 *       - $ref: '#/components/parameters/limit'
 *       - name: workflowId
 *         in: query
 *         description: Filter by workflow ID
 *         schema:
 *           type: string
 *       - name: status
 *         in: query
 *         description: Filter by execution status
 *         schema:
 *           type: string
 *           enum: [RUNNING, SUCCESS, ERROR, CANCELLED, PAUSED, TIMEOUT]
 *       - name: startedAfter
 *         in: query
 *         description: Filter executions started after this date
 *         schema:
 *           type: string
 *           format: date-time
 *       - name: startedBefore
 *         in: query
 *         description: Filter executions started before this date
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: List of executions
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Execution'
 *                 pagination:
 *                   $ref: '#/components/schemas/PaginationMeta'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/",
  requireAuth,
  requireWorkspace,
  validateQuery(ExecutionQuerySchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const {
      page = 1,
      limit = 10,
      workflowId,
      status,
      startedAfter,
      startedBefore,
    } = req.query as any;
    const offset = (page - 1) * limit;
    const workspaceId = req.workspace?.workspaceId;

    const filters = {
      workflowId,
      status,
      startDate: startedAfter ? new Date(startedAfter) : undefined,
      endDate: startedBefore ? new Date(startedBefore) : undefined,
      limit: parseInt(limit),
      offset: parseInt(offset.toString()),
    };

    const result = await getExecutionService().listExecutions(
      req.user!.id,
      filters,
      { workspaceId }
    );

    const response: ApiResponse = {
      success: true,
      data: result.executions,
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /executions/{id}:
 *   get:
 *     summary: Get execution by ID
 *     description: Retrieve detailed information about a specific execution
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Execution ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Execution details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Execution'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Execution not found
 */
router.get(
  "/:id",
  requireAuth,
  requireWorkspace,
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const execution = await getExecutionService().getExecution(
      req.params.id,
      req.user!.id,
      { workspaceId }
    );

    if (!execution) {
      throw new AppError("Execution not found", 404, "EXECUTION_NOT_FOUND");
    }

    const response: ApiResponse = {
      success: true,
      data: execution,
    };

    res.json(response);
  })
);

// GET /api/executions/:id/progress - Get execution progress
router.get(
  "/:id/progress",
  requireAuth,
  requireWorkspace,
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {

    const progress = await getExecutionService().getExecutionProgress(
      req.params.id,
      req.user!.id,
      req.workspace!.workspaceId
    );

    if (!progress) {
      throw new AppError("Execution not found", 404, "EXECUTION_NOT_FOUND");
    }

    const response: ApiResponse = {
      success: true,
      data: progress,
    };

    res.set("Cache-Control", "private, no-store").json(response);
  })
);

// DELETE /api/executions/:id - Delete execution
router.delete(
  "/:id",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {

    const deleted = await getExecutionService().deleteExecution(req.params.id, req.workspace!.workspaceId, req.user!.id);
    if (!deleted) throw new AppError("Execution not found", 404, "EXECUTION_NOT_FOUND");
    res.json({ success: true, data: { id: req.params.id } });
  })
);

/**
 * @swagger
 * /executions/{id}/cancel:
 *   post:
 *     summary: Cancel execution
 *     description: Cancel a running workflow execution
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Execution ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Execution cancelled
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *       400:
 *         description: Cannot cancel execution
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Execution not found
 */
router.post(
  "/:id/cancel",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {

    const result = await getExecutionService().cancelExecution(
      req.params.id,
      req.user!.id,
      req.workspace!.workspaceId
    );

    if (!result.success) {
      const errorMessage =
        result.error?.message || "Failed to cancel execution";
      const statusCode = result.error?.code === "EXECUTION_FINISHED" ? 409 : errorMessage.includes("not found") ? 404 : 400;
      throw new AppError(errorMessage, statusCode, "EXECUTION_CANCEL_FAILED");
    }

    const response: ApiResponse = {
      success: true,
      data: result.data,
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /executions/{id}/retry:
 *   post:
 *     summary: Retry execution
 *     description: Retry a failed workflow execution
 *     tags: [Executions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Execution ID
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Execution retried
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Execution'
 *       400:
 *         description: Cannot retry execution
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Execution not found
 */
router.post(
  "/:id/retry",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {

    const result = await getExecutionService().retryExecution(
      req.params.id,
      req.user!.id,
      req.workspace!.workspaceId
    );

    if (!result.success) {
      if (result.error?.code === "OUTCOME_UNKNOWN") throw new AppError(result.error.message, 409, "OUTCOME_UNKNOWN");
      if (result.error?.code === "DUPLICATE_RETRY") throw new AppError("This execution already has a retry", 409, "DUPLICATE_RETRY");
      const errorMessage = result.error?.message || "Failed to retry execution";
      const statusCode = errorMessage.includes("not found") ? 404 : 400;
      throw new AppError(errorMessage, statusCode, "EXECUTION_RETRY_FAILED");
    }

    const response: ApiResponse = {
      success: true,
      data: result.data,
    };

    res.status(201).json(response);
  })
);

router.post("/:id/replay",requireAuth,requireWorkspace,requireWorkspaceRole(["OWNER","ADMIN","MEMBER"]),
  validateParams(IdParamSchema),asyncHandler(async(req:WorkspaceRequest,res:Response)=>{
    const data=await getExecutionService().replaySteps(req.params.id,req.user!.id,req.workspace!.workspaceId,req.body.nodeId,req.body.mode)
    res.status(201).json({success:true,data})
  }))

// GET /api/executions/stats - Get execution statistics
router.get(
  "/stats",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const stats = await getExecutionService().getExecutionStats(req.user!.id, { workspaceId });

    const response: ApiResponse = {
      success: true,
      data: stats,
    };

    res.json(response);
  })
);

// GET /api/executions/realtime/info - Get real-time monitoring info
router.get(
  "/realtime/info",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const socketService = global.socketService;

    const response: ApiResponse = {
      success: true,
      data: {
        websocketUrl: `ws://localhost:${process.env.PORT || 4000}`,
        connectedUsers: socketService
          ? socketService.getConnectedUsersCount()
          : 0,
        supportedEvents: [
          "execution-event",
          "execution-progress",
          "execution-log",
          "node-execution-event",
          "execution-status",
        ],
        subscriptionEvents: [
          "subscribe-execution",
          "unsubscribe-execution",
          "subscribe-workflow",
          "unsubscribe-workflow",
        ],
      },
    };

    res.json(response);
  })
);

// GET /api/executions/:id/subscribers - Get execution subscribers count
router.get(
  "/:id/subscribers",
  requireAuth,
  requireWorkspace,
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const socketService = global.socketService;
    if (!await getExecutionService().getExecution(req.params.id, req.user!.id, req.workspace)) {
      throw new AppError("Execution not found", 404, "EXECUTION_NOT_FOUND");
    }
    const subscribersCount = socketService
      ? socketService.getExecutionSubscribersCount(req.params.id)
      : 0;

    const response: ApiResponse = {
      success: true,
      data: {
        executionId: req.params.id,
        subscribersCount,
      },
    };

    res.json(response);
  })
);

// GET /api/executions/queue/failed - Get failed jobs from the queue
router.get(
  "/queue/failed",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { start = 0, limit = 10 } = req.query as any;
    const startIndex = Number(start);
    if (!Number.isSafeInteger(startIndex) || startIndex < 0 || !Number.isSafeInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 100) throw new AppError("Invalid pagination", 400, "VALIDATION_ERROR");
    const endIndex = startIndex + Number(limit) - 1;

    const result = await getExecutionService().getFailedJobs(startIndex, endIndex, req.workspace!.workspaceId, req.user!.id);

    if (!result) {
      const response: ApiResponse = {
        success: true,
        data: {
          jobs: [],
          total: 0,
          message: "Queue service not available",
        },
      };
      return res.json(response);
    }

    const response: ApiResponse = {
      success: true,
      data: result,
      pagination: {
        page: Math.floor(startIndex / Number(limit)) + 1,
        totalPages: Math.ceil(result.total / Number(limit)),
        limit: Number(limit),
        total: result.total,
      },
    };

    res.json(response);
  })
);

// POST /api/executions/queue/failed/:id/retry - Retry a failed job
router.post(
  "/queue/failed/:id/retry",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const result = await getExecutionService().retryFailedJob(
      req.params.id,
      req.user!.id,
      req.workspace!.workspaceId
    );

    if (!result.success) {
      if (result.error?.code === "OUTCOME_UNKNOWN") throw new AppError(result.error.message, 409, "OUTCOME_UNKNOWN");
      if (result.error?.code === "DUPLICATE_RETRY") throw new AppError("This execution already has a retry", 409, "DUPLICATE_RETRY");
      const errorMessage = result.error?.message || "Failed to retry job";
      const statusCode = errorMessage.includes("not found") ? 404 : 400;
      throw new AppError(errorMessage, statusCode, "RETRY_FAILED_JOB_ERROR");
    }

    const response: ApiResponse = {
      success: true,
      data: result.data,
    };

    res.status(201).json(response);
  })
);

// Dismiss only the failed queue entry. Keep the durable execution history.
router.delete(
  "/queue/failed/:id",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const removed = await getExecutionService().dismissFailedJob(req.params.id, req.user!.id, req.workspace!.workspaceId);
    if (!removed) throw new AppError("Failed job not found", 404, "FAILED_JOB_NOT_FOUND");
    res.json({ success: true, data: { id: req.params.id } });
  })
);

// GET /api/executions/queue/stats - Get queue statistics
router.get(
  "/queue/stats",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const stats = await getExecutionService().getQueueStats();

    const response: ApiResponse = {
      success: true,
      data: stats || {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        message: "Queue service not available",
      },
    };

    res.json(response);
  })
);

export { router as executionRoutes };


