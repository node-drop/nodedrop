import { Response, Router } from "express";
import { requireAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import {
    validateBody,
    validateParams,
    validateQuery,
} from "../middleware/validation";
import {
    WorkspaceRequest,
    checkWorkspaceLimit,
    requireWorkspace,
    requireWorkspaceRole,
} from "../middleware/workspace";
import { CategoryServiceDrizzle } from "../services/CategoryService.drizzle";
import { workflowService } from "../services/WorkflowService";
import {
    ApiResponse,
    CreateWorkflowSchema,
    IdParamSchema,
    LimitQuerySchema,
    UpdateWorkflowSchema,
    WorkflowQuerySchema,
} from "../types/api";
import { validateWorkflow } from "../utils/workflowValidator";

const router = Router();
const categoryService = new CategoryServiceDrizzle();

/**
 * @swagger
 * /workflows:
 *   get:
 *     summary: List all workflows
 *     description: Retrieve a paginated list of workflows for the authenticated user
 *     tags: [Workflows]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - $ref: '#/components/parameters/page'
 *       - $ref: '#/components/parameters/limit'
 *       - name: sortBy
 *         in: query
 *         description: Field to sort by
 *         schema:
 *           type: string
 *           enum: [name, createdAt, updatedAt]
 *           default: createdAt
 *       - name: sortOrder
 *         in: query
 *         description: Sort order
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *           default: desc
 *       - name: category
 *         in: query
 *         description: Filter by category
 *         schema:
 *           type: string
 *       - name: tags
 *         in: query
 *         description: Filter by tags (comma-separated)
 *         schema:
 *           type: string
 *       - name: active
 *         in: query
 *         description: Filter by active status
 *         schema:
 *           type: boolean
 *     responses:
 *       200:
 *         description: List of workflows
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/WorkflowListResponse'
 *             example:
 *               success: true
 *               data:
 *                 - id: wf_abc123
 *                   name: Customer Onboarding
 *                   description: Automated customer onboarding flow
 *                   category: Sales
 *                   tags: ["automation", "sales"]
 *                   active: true
 *                   createdAt: "2024-01-15T10:30:00Z"
 *                   updatedAt: "2024-01-20T14:45:00Z"
 *               pagination:
 *                 page: 1
 *                 limit: 20
 *                 total: 45
 *                 totalPages: 3
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 */

/**
 * @swagger
 * /workflows:
 *   post:
 *     summary: Create a new workflow
 *     description: Create a new workflow in the current workspace
 *     tags: [Workflows]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateWorkflowRequest'
 *           example:
 *             name: My New Workflow
 *             description: This workflow automates customer notifications
 *             category: Marketing
 *             tags: ["automation", "email", "notifications"]
 *             settings:
 *               saveExecutionHistory: true
 *               executionTimeout: 300
 *     responses:
 *       201:
 *         description: Workflow created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Workflow'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 */

/**
 * @swagger
 * /workflows/{id}:
 *   get:
 *     summary: Get workflow by ID
 *     description: Retrieve a specific workflow by its ID
 *     tags: [Workflows]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Workflow ID
 *         schema:
 *           type: string
 *           example: wf_abc123
 *     responses:
 *       200:
 *         description: Workflow details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Workflow'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */

/**
 * @swagger
 * /workflows/{id}:
 *   put:
 *     summary: Update workflow
 *     description: Update an existing workflow
 *     tags: [Workflows]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Workflow ID
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateWorkflowRequest'
 *     responses:
 *       200:
 *         description: Workflow updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Workflow'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */

/**
 * @swagger
 * /workflows/{id}:
 *   delete:
 *     summary: Delete workflow
 *     description: Delete a workflow permanently
 *     tags: [Workflows]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Workflow ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Workflow deleted successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Workflow deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */

/**
 * @swagger
 * /workflows/{id}/execute:
 *   post:
 *     summary: Execute workflow
 *     description: Trigger a workflow execution manually
 *     tags: [Workflows]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Workflow ID
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               triggerData:
 *                 type: object
 *                 description: Input data for the workflow
 *                 additionalProperties: true
 *               environment:
 *                 type: string
 *                 enum: [DEVELOPMENT, STAGING, PRODUCTION]
 *                 default: DEVELOPMENT
 *           example:
 *             triggerData:
 *               userId: "user_123"
 *               email: "user@example.com"
 *             environment: DEVELOPMENT
 *     responses:
 *       200:
 *         description: Workflow execution started
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     executionId:
 *                       type: string
 *                       example: exec_xyz789
 *                     status:
 *                       type: string
 *                       example: RUNNING
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */

// GET /api/workflows/for-trigger - Get workflows with active triggers for triggering
router.get(
  "/for-trigger",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    
    // Get workflows with triggers field included
    const result = await workflowService.listWorkflows(
      req.user!.id,
      { page: 1, limit: 100, sortOrder: 'desc' },
      { workspaceId }
    );
    
    // Filter workflows that have active triggers and format for node options
    const workflowOptions = result.workflows
      .filter((workflow: any) => {
        const triggers = (workflow.triggers as any[]) || [];
        return triggers.some((trigger: any) => trigger.active === true);
      })
      .map((workflow: any) => ({
        id: workflow.id,
        name: workflow.name,
        description: workflow.description,
        active: workflow.active,
        triggers: ((workflow.triggers as any[]) || [])
          .filter((trigger: any) => trigger.active === true)
          .map((trigger: any) => ({
            id: trigger.id,
            type: trigger.type,
            nodeId: trigger.nodeId,
            description:
              trigger.settings?.description || `${trigger.type} trigger`,
          })),
      }));

    const response: ApiResponse = {
      success: true,
      data: workflowOptions,
    };

    res.json(response);
  })
);

// GET /api/workflows/:id/triggers - Get triggers for a specific workflow
router.get(
  "/:id/triggers",
  requireAuth,
  requireWorkspace,
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const workflow = await workflowService.getWorkflow(
      req.params.id,
      req.user!.id,
      { workspaceId }
    );

    const triggers = ((workflow.triggers as any[]) || [])
      .filter((trigger: any) => trigger.active === true)
      .map((trigger: any) => ({
        id: trigger.id,
        type: trigger.type,
        nodeId: trigger.nodeId,
        description: trigger.settings?.description || `${trigger.type} trigger`,
        settings: trigger.settings,
      }));

    const response: ApiResponse = {
      success: true,
      data: triggers,
    };

    res.json(response);
  })
);

// GET /api/workflows/:id/upcoming-executions - Get upcoming scheduled executions
router.get(
  "/:id/upcoming-executions",
  requireAuth,
  requireWorkspace,
  validateParams(IdParamSchema),
  validateQuery(LimitQuerySchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const workflow = await workflowService.getWorkflow(
      req.params.id,
      req.user!.id,
      { workspaceId }
    );

    const { limit } = req.query as unknown as { limit: number };
    const upcomingExecutions = await workflowService.getUpcomingExecutions(
      workflow,
      limit
    );

    const response: ApiResponse = {
      success: true,
      data: upcomingExecutions,
    };

    res.json(response);
  })
);

// GET /api/workflows/categories - Get available workflow categories
router.get(
  "/categories",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const categories = await categoryService.getAvailableCategories(
      req.user!.id
    );

    const response: ApiResponse = {
      success: true,
      data: categories,
    };

    res.json(response);
  })
);

// POST /api/workflows/categories - Create a new category
router.post(
  "/categories",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const category = await categoryService.createCategory(
      req.user!.id,
      req.body
    );

    const response: ApiResponse = {
      success: true,
      data: category,
    };

    res.status(201).json(response);
  })
);

// DELETE /api/workflows/categories/:name - Delete a category
router.delete(
  "/categories/:name",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const result = await categoryService.deleteCategory(
      req.user!.id,
      req.params.name
    );

    const response: ApiResponse = {
      success: true,
      data: result,
    };

    res.json(response);
  })
);

// GET /api/workflows - List workflows
router.get(
  "/",
  requireAuth,
  requireWorkspace,
  validateQuery(WorkflowQuerySchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const result = await workflowService.listWorkflows(
      req.user!.id,
      req.query as any,
      { workspaceId }
    );

    const response: ApiResponse = {
      success: true,
      data: result.workflows,
      pagination: result.pagination,
    };

    res.json(response);
  })
);

// POST /api/workflows - Create workflow
router.post(
  "/",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  checkWorkspaceLimit("workflow"),
  validateBody(CreateWorkflowSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const workflow = await workflowService.createWorkflow(
      req.user!.id,
      req.body,
      { workspaceId }
    );

    const response: ApiResponse = {
      success: true,
      data: workflow,
    };

    res.status(201).json(response);
  })
);

// GET /api/workflows/:id - Get workflow by ID
router.get(
  "/:id",
  requireAuth,
  requireWorkspace,
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const workflow = await workflowService.getWorkflow(
      req.params.id,
      req.user!.id,
      { workspaceId }
    );

    const response: ApiResponse = {
      success: true,
      data: workflow,
    };

    res.json(response);
  })
);

// PUT /api/workflows/:id - Update workflow
router.put(
  "/:id",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  validateBody(UpdateWorkflowSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const workflow = await workflowService.updateWorkflow(
      req.params.id,
      req.user!.id,
      req.body,
      { workspaceId }
    );

    const response: ApiResponse = {
      success: true,
      data: workflow,
    };

    res.json(response);
  })
);

// DELETE /api/workflows/:id - Delete workflow
router.delete(
  "/:id",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    await workflowService.deleteWorkflow(req.params.id, req.user!.id, { workspaceId });

    const response: ApiResponse = {
      success: true,
      data: { message: "Workflow deleted successfully" },
    };

    res.json(response);
  })
);

// POST /api/workflows/:id/duplicate - Duplicate workflow
router.post(
  "/:id/duplicate",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  checkWorkspaceLimit("workflow"),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const { name } = req.body;
    const workflow = await workflowService.duplicateWorkflow(
      req.params.id,
      req.user!.id,
      name,
      { workspaceId }
    );

    const response: ApiResponse = {
      success: true,
      data: workflow,
    };

    res.status(201).json(response);
  })
);

// POST /api/workflows/:id/validate - Validate workflow
router.post(
  "/:id/validate",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  validateParams(IdParamSchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    const workflow = await workflowService.getWorkflow(
      req.params.id,
      req.user!.id,
      { workspaceId }
    );
    const validation = validateWorkflow(workflow);

    const response: ApiResponse = {
      success: true,
      data: validation,
    };

    res.json(response);
  })
);

export { router as workflowRoutes };
