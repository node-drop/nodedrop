import express, { Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { requireAuth } from "../middleware/auth";
import ExecutionHistoryService, {
    ExecutionHistoryQuery,
} from "../services/execution/ExecutionHistoryService";
import { requireWorkspace, requireWorkspaceRole, WorkspaceRequest } from "../middleware/workspace";

const router = express.Router();
const historyService = new ExecutionHistoryService();
router.use(requireAuth, requireWorkspace);
if (process.env.NODE_ENV === "production") {
  router.get(["/:executionId/debug", "/:executionId/export"], (_req, res) => res.sendStatus(404));
  router.post("/:executionId/logs", (_req, res) => res.sendStatus(404));
}

/**
 * Query execution history with filtering
 * GET /api/execution-history
 */
router.get(
  "/",
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };
    const {
      workflowId,
      status,
      executionType,
      startDate,
      endDate,
      limit = "50",
      offset = "0",
      sortBy = "startedAt",
      sortOrder = "desc",
    } = req.query;

    try {
      const query: ExecutionHistoryQuery = {
        ...scope,
        limit: Math.min(200, Math.max(1, Number.parseInt(String(limit), 10) || 50)),
        offset: Math.max(0, Number.parseInt(String(offset), 10) || 0),
        sortBy: sortBy as any,
        sortOrder: sortOrder as any,
      };

      if (workflowId) {
        query.workflowId = workflowId as string;
      }

      if (status) {
        query.status = (status as string).split(",");
      }

      if (executionType) {
        query.executionType = (executionType as string).split(",");
      }

      if (startDate && endDate) {
        query.dateRange = {
          startDate: new Date(startDate as string),
          endDate: new Date(endDate as string),
        };
      }

      const result = await historyService.queryExecutionHistory(query);

      res.json({
        success: true,
        ...result,
      });
    } catch {
      res.status(500).json({
        error: "Failed to query execution history",
      });
    }
  })
);

/**
 * Get execution analytics for a user or workflow
 * GET /api/execution-history/analytics
 */
router.get(
  "/analytics",
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };
    const { workflowId, startDate, endDate } = req.query;

    try {
      const timeRange =
        startDate && endDate
          ? {
              startDate: new Date(startDate as string),
              endDate: new Date(endDate as string),
            }
          : undefined;

      const analytics = await historyService.getExecutionAnalytics(
        scope,
        workflowId as string,
        timeRange
      );

      res.json({
        success: true,
        analytics,
      });
    } catch {
      res.status(500).json({
        error: "Failed to get execution analytics",
      });
    }
  })
);

/**
 * Get detailed debug information for an execution
 * GET /api/execution-history/:executionId/debug
 */
router.get(
  "/:executionId/debug",
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { executionId } = req.params;
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };

    try {
      const debugInfo = await historyService.getExecutionDebugInfo(executionId, scope);

      if (!debugInfo) {
        return res.status(404).json({ error: "Debug information not found" });
      }

      res.json({
        success: true,
        debugInfo,
      });
    } catch {
      res.status(500).json({
        error: "Failed to get debug information",
      });
    }
  })
);

/**
 * Get execution logs
 * GET /api/execution-history/:executionId/logs
 */
router.get(
  "/:executionId/logs",
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { executionId } = req.params;
    const { level, nodeId } = req.query;
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };

    try {
      // Check if execution belongs to user
      const execution = await historyService.canRead(executionId, scope);

      if (!execution) {
        return res.status(404).json({ error: "Execution not found" });
      }

      const logs = historyService.getExecutionLogs(
        executionId,
        level as any,
        nodeId as string
      );

      res.json({
        success: true,
        logs,
        count: logs.length,
      });
    } catch {
      res.status(500).json({
        error: "Failed to get execution logs",
      });
    }
  })
);

/**
 * Export execution data for debugging
 * GET /api/execution-history/:executionId/export
 */
router.get(
  "/:executionId/export",
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { executionId } = req.params;
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };

    try {
      const exportData = await historyService.exportExecutionData(executionId, scope);
      if (!exportData) return res.status(404).json({ error: "Execution not found" });

      // Set headers for file download
      res.setHeader("Content-Type", "application/json");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="execution-${executionId}-debug.json"`
      );

      res.json(exportData);
    } catch {
      res.status(500).json({
        error: "Failed to export execution data",
      });
    }
  })
);

/**
 * Search executions by error pattern
 * GET /api/execution-history/search/errors
 */
router.get(
  "/search/errors",
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };
    const { pattern, limit = "50" } = req.query;

    if (!pattern) {
      return res.status(400).json({ error: "Error pattern is required" });
    }

    try {
      const executions = await historyService.searchExecutionsByError(
        pattern as string,
        scope,
        Math.min(200, Math.max(1, Number.parseInt(String(limit), 10) || 50))
      );

      res.json({
        success: true,
        executions,
        count: executions.length,
        pattern,
      });
    } catch {
      res.status(500).json({
        error: "Failed to search executions by error",
      });
    }
  })
);

/**
 * Add execution log entry (for debugging/testing)
 * POST /api/execution-history/:executionId/logs
 */
router.post(
  "/:executionId/logs",
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { executionId } = req.params;
    const { level, message, nodeId, metadata } = req.body;
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };

    if (!level || !message) {
      return res.status(400).json({ error: "level and message are required" });
    }

    try {
      // Check if execution belongs to user
      const execution = await historyService.canRead(executionId, scope);

      if (!execution) {
        return res.status(404).json({ error: "Execution not found" });
      }

      historyService.addExecutionLog(
        executionId,
        level,
        message,
        nodeId,
        metadata,
        "user"
      );

      res.json({
        success: true,
        message: "Log entry added successfully",
      });
    } catch {
      res.status(500).json({
        error: "Failed to add log entry",
      });
    }
  })
);

/**
 * Clear execution logs
 * DELETE /api/execution-history/:executionId/logs
 */
router.delete(
  "/:executionId/logs",
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { executionId } = req.params;
    const scope = { userId: req.user!.id, workspaceId: req.workspace!.workspaceId };

    try {
      // Check if execution belongs to user
      const execution = await historyService.canRead(executionId, scope);

      if (!execution) {
        return res.status(404).json({ error: "Execution not found" });
      }

      historyService.clearExecutionLogs(executionId);

      res.json({
        success: true,
        message: "Execution logs cleared successfully",
      });
    } catch {
      res.status(500).json({
        error: "Failed to clear logs",
      });
    }
  })
);

export default router;
