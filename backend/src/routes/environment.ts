import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from "../middleware/workspace";
import { validateQuery } from "../middleware/validation";
import { getWorkflowEnvironmentService } from "../services/WorkflowEnvironmentService.factory";
import { DeploymentHistoryQuerySchema } from "../types/api";
import { EnvironmentType } from "../types/environment";
import { AppError } from "../utils/errors";

const router = Router();
const canWrite = requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]);

/**
 * GET /api/workflows/:workflowId/environments
 * Get all environments for a workflow
 */
router.get(
  "/workflows/:workflowId/environments",
  requireAuth,
  requireWorkspace,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId } = req.params;
      const userId = req.user!.id;

      const environments = await getWorkflowEnvironmentService(req.workspace!.workspaceId).getWorkflowEnvironments(
        workflowId,
        userId
      );

      res.json({
        success: true,
        data: environments,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/workflows/:workflowId/environments/summary
 * Get summary of all environments
 */
router.get(
  "/workflows/:workflowId/environments/summary",
  requireAuth,
  requireWorkspace,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId } = req.params;
      const userId = req.user!.id;

      const summaries = await getWorkflowEnvironmentService(req.workspace!.workspaceId).getEnvironmentSummaries(
        workflowId,
        userId
      );

      res.json({
        success: true,
        data: summaries,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/workflows/:workflowId/environments/compare
 * Compare two environments
 */
router.get(
  "/workflows/:workflowId/environments/compare",
  requireAuth,
  requireWorkspace,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId } = req.params;
      const userId = req.user!.id;
      const { source, target } = req.query;

      if (!source || !target) {
        throw new AppError("Source and target environments are required", 400);
      }

      if (
        !Object.values(EnvironmentType).includes(source as EnvironmentType) ||
        !Object.values(EnvironmentType).includes(target as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const comparison = await getWorkflowEnvironmentService(req.workspace!.workspaceId).compareEnvironments(
        workflowId,
        source as EnvironmentType,
        target as EnvironmentType,
        userId
      );

      res.json({
        success: true,
        data: comparison,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/workflows/:workflowId/environments/:environment
 * Get a specific environment
 */
router.get(
  "/workflows/:workflowId/environments/:environment",
  requireAuth,
  requireWorkspace,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const env = await getWorkflowEnvironmentService(req.workspace!.workspaceId).getEnvironment(
        workflowId,
        environment as EnvironmentType,
        userId
      );

      if (!env) {
        throw new AppError("Environment not found", 404);
      }

      res.json({
        success: true,
        data: env,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/workflows/:workflowId/environments
 * Create a new environment
 */
router.post(
  "/workflows/:workflowId/environments",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId } = req.params;
      const userId = req.user!.id;
      const { environment, version, deploymentNote } = req.body;

      if (!environment) {
        throw new AppError("Environment type is required", 400);
      }

      if (!Object.values(EnvironmentType).includes(environment)) {
        throw new AppError("Invalid environment type", 400);
      }

      const newEnvironment = await getWorkflowEnvironmentService(req.workspace!.workspaceId).createEnvironment(
        userId,
        {
          workflowId,
          environment,
          version,
          deploymentNote,
        }
      );

      res.status(201).json({
        success: true,
        data: newEnvironment,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/workflows/:workflowId/environments/deploy
 * Deploy from one environment to another
 */
router.post(
  "/workflows/:workflowId/environments/deploy",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId } = req.params;
      const userId = req.user!.id;
      const {
        sourceEnvironment,
        targetEnvironment,
        version,
        deploymentNote,
        copyVariables,
        activateAfterDeploy,
      } = req.body;

      if (!sourceEnvironment || !targetEnvironment) {
        throw new AppError("Source and target environments are required", 400);
      }

      if (
        !Object.values(EnvironmentType).includes(sourceEnvironment) ||
        !Object.values(EnvironmentType).includes(targetEnvironment)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const result = await getWorkflowEnvironmentService(req.workspace!.workspaceId).deployToEnvironment(
        workflowId,
        userId,
        {
          sourceEnvironment,
          targetEnvironment,
          version,
          deploymentNote,
          copyVariables,
          activateAfterDeploy,
        }
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/workflows/:workflowId/environments/:environment/update
 * Update environment with current workflow state
 */
router.post(
  "/workflows/:workflowId/environments/:environment/update",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;
      const { version, deploymentNote, copyVariables } = req.body;

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const result = await getWorkflowEnvironmentService(req.workspace!.workspaceId).updateEnvironment(
        workflowId,
        userId,
        {
          environment: environment as EnvironmentType,
          version,
          deploymentNote,
          copyVariables,
        }
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/workflows/:workflowId/environments/:environment/promote
 * Promote environment to next level
 */
router.post(
  "/workflows/:workflowId/environments/:environment/promote",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;
      const { version, deploymentNote, activateAfterDeploy } = req.body;

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const result = await getWorkflowEnvironmentService(req.workspace!.workspaceId).promoteEnvironment(
        workflowId,
        environment as EnvironmentType,
        userId,
        {
          version,
          deploymentNote,
          activateAfterDeploy,
        }
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/workflows/:workflowId/environments/:environment/rollback
 * Rollback environment to previous deployment
 */
router.post(
  "/workflows/:workflowId/environments/:environment/rollback",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;
      const { deploymentId, deploymentNote } = req.body;

      if (!deploymentId) {
        throw new AppError("Deployment ID is required", 400);
      }

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const result = await getWorkflowEnvironmentService(req.workspace!.workspaceId).rollbackEnvironment(
        workflowId,
        environment as EnvironmentType,
        userId,
        {
          deploymentId,
          deploymentNote,
        }
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/workflows/:workflowId/environments/:environment/deployments
 * Get deployment history
 */
router.get(
  "/workflows/:workflowId/environments/:environment/deployments",
  requireAuth,
  requireWorkspace,
  validateQuery(DeploymentHistoryQuerySchema),
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;
      const { page, limit } = req.query as unknown as { page: number; limit: number };

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const history = await getWorkflowEnvironmentService(req.workspace!.workspaceId).getDeploymentHistory(
        workflowId,
        environment as EnvironmentType,
        userId,
        page,
        limit
      );

      res.json({
        success: true,
        data: history,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * PUT /api/workflows/:workflowId/environments/:environment/activate
 * Activate an environment
 */
router.put(
  "/workflows/:workflowId/environments/:environment/activate",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const result = await getWorkflowEnvironmentService(req.workspace!.workspaceId).activateEnvironment(
        workflowId,
        environment as EnvironmentType,
        userId
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * PUT /api/workflows/:workflowId/environments/:environment/deactivate
 * Deactivate an environment
 */
router.put(
  "/workflows/:workflowId/environments/:environment/deactivate",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      const result = await getWorkflowEnvironmentService(req.workspace!.workspaceId).deactivateEnvironment(
        workflowId,
        environment as EnvironmentType,
        userId
      );

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * DELETE /api/workflows/:workflowId/environments/:environment
 * Delete an environment
 */
router.delete(
  "/workflows/:workflowId/environments/:environment",
  requireAuth,
  requireWorkspace,
  canWrite,
  async (req: WorkspaceRequest, res, next) => {
    try {
      const { workflowId, environment } = req.params;
      const userId = req.user!.id;

      if (
        !Object.values(EnvironmentType).includes(environment as EnvironmentType)
      ) {
        throw new AppError("Invalid environment type", 400);
      }

      await getWorkflowEnvironmentService(req.workspace!.workspaceId).deleteEnvironment(
        workflowId,
        environment as EnvironmentType,
        userId
      );

      res.json({
        success: true,
        message: "Environment deleted successfully",
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
