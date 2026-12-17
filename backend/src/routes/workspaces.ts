import { audit, recentAudit } from "../services/WorkspaceAudit";
import { requireWorkspaceRole } from "../middleware/workspace";
/**
 * Workspace Routes
 * 
 * API endpoints for workspace management in multi-tenant SaaS.
 * 
 * Edition behavior:
 * - Community: Single workspace per user, no multi-workspace features
 * - Cloud: Full multi-workspace, team collaboration, invitations
 */

import { Router, Response } from "express";
import { WorkspaceRoleSchema } from "../types/workspace.types";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth";
import { requireWorkspace, WorkspaceRequest } from "../middleware/workspace";
import { requireEditionFeature } from "../middleware/edition";
import { asyncHandler } from "../middleware/asyncHandler";
import { WorkspaceService } from "../services/WorkspaceService";
import { AppError } from "../middleware/errorHandler";
import { isFeatureEnabled } from "../config/edition";

const router = Router();

router.get("/:workspaceId/audit", requireAuth, requireWorkspace, requireWorkspaceRole(["OWNER", "ADMIN"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    res.set("Cache-Control", "no-store");
    res.json({ success: true, data: await recentAudit(req.workspace!.workspaceId) });
  })
);

// Legacy clients send lowercase values. Never turn a misspelled or read-only
// role into a write-capable membership by falling back to MEMBER.
function assignableRole(value: unknown) {
  const role = WorkspaceRoleSchema.safeParse(typeof value === "string" ? value.toUpperCase() : value);
  if (!role.success || role.data === "OWNER") {
    throw new AppError("Invalid role", 400, "INVALID_ROLE");
  }
  return role.data;
}

// ============================================
// WORKSPACE CRUD
// ============================================

/**
 * @swagger
 * /workspaces:
 *   get:
 *     summary: List workspaces
 *     description: Get all workspaces for the authenticated user
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of workspaces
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
 *                     $ref: '#/components/schemas/Workspace'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const workspaces = await WorkspaceService.getUserWorkspaces(req.user!.id);
    res.json({ success: true, data: workspaces });
  })
);

/**
 * GET /api/workspaces/can-create
 * Check if user can create more workspaces
 * Cloud only - Community edition always returns false (single workspace)
 */
router.get(
  "/can-create",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    // In community edition, users cannot create additional workspaces
    if (!isFeatureEnabled('multiWorkspace')) {
      res.json({ 
        success: true, 
        data: { 
          allowed: false, 
          reason: 'Multi-workspace is a Cloud feature. Upgrade to NodeDrop Cloud for multiple workspaces.',
          currentCount: 1,
          maxAllowed: 1
        } 
      });
      return;
    }
    const result = await WorkspaceService.canCreateWorkspace(req.user!.id);
    res.json({ success: true, data: result });
  })
);

/**
 * @swagger
 * /workspaces:
 *   post:
 *     summary: Create workspace
 *     description: Create a new workspace (Cloud edition only)
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *                 example: My Workspace
 *               slug:
 *                 type: string
 *                 example: my-workspace
 *               description:
 *                 type: string
 *     responses:
 *       201:
 *         description: Workspace created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Workspace'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Feature not available in Community edition
 */
router.post(
  "/",
  requireAuth,
  requireEditionFeature('multiWorkspace'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { name, slug, description } = req.body;

    if (!name) {
      throw new AppError("Workspace name is required", 400, "NAME_REQUIRED");
    }

    const workspace = await WorkspaceService.createWorkspace(req.user!.id, {
      name,
      slug,
      description,
    });

    res.status(201).json({ success: true, data: workspace });
  })
);

/**
 * GET /api/workspaces/:workspaceId
 * Get workspace details
 */
router.get(
  "/:workspaceId",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const workspace = await WorkspaceService.getWorkspace(
      req.params.workspaceId,
      req.user!.id
    );
    res.json({ success: true, data: workspace });
  })
);

/**
 * PATCH /api/workspaces/:workspaceId
 * Update workspace
 */
router.patch(
  "/:workspaceId",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { name, slug, description, settings } = req.body;

    const workspace = await WorkspaceService.updateWorkspace(
      req.params.workspaceId,
      req.user!.id,
      { name, slug, description, settings }
    );
    await audit(req.params.workspaceId, req.user!.id, "workspace.update");

    res.json({ success: true, data: workspace });
  })
);

/**
 * DELETE /api/workspaces/:workspaceId
 * Delete workspace (owner only)
 */
router.delete(
  "/:workspaceId",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    await WorkspaceService.deleteWorkspace(req.params.workspaceId, req.user!.id);
    await audit(req.params.workspaceId, req.user!.id, "workspace.delete");
    res.json({ success: true });
  })
);

// ============================================
// WORKSPACE MEMBERS
// ============================================

/**
 * GET /api/workspaces/:workspaceId/members
 * List workspace members
 */
router.get(
  "/:workspaceId/members",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const members = await WorkspaceService.getMembers(
      req.params.workspaceId,
      req.user!.id
    );
    res.json({ success: true, data: members });
  })
);

/**
 * POST /api/workspaces/:workspaceId/members/invite
 * Invite a new member to workspace
 * Cloud only - Community edition is single-user
 */
router.post(
  "/:workspaceId/members/invite",
  requireAuth,
  requireEditionFeature('memberInvitations'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { email, role } = req.body;

    if (!email) {
      throw new AppError("Email is required", 400, "EMAIL_REQUIRED");
    }

    const memberRole = assignableRole(role === undefined ? "MEMBER" : role);

    const invitation = await WorkspaceService.inviteMember(
      req.params.workspaceId,
      req.user!.id,
      email,
      memberRole
    );

    await audit(req.params.workspaceId, req.user!.id, "member.invite");
    res.status(201).json({ success: true, data: invitation });
  })
);

/**
 * POST /api/workspaces/invitations/:token/accept
 * Accept a workspace invitation
 * Cloud only - Community edition is single-user
 */
router.post(
  "/invitations/:token/accept",
  requireAuth,
  requireEditionFeature('memberInvitations'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const workspace = await WorkspaceService.acceptInvitation(
      req.params.token,
      req.user!.id
    );
    res.json({ success: true, data: workspace });
  })
);

/**
 * PATCH /api/workspaces/:workspaceId/members/:userId
 * Update member role
 */
router.patch(
  "/:workspaceId/members/:userId",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { role } = req.body;

    if (!role) {
      throw new AppError("Role is required", 400, "ROLE_REQUIRED");
    }

    const member = await WorkspaceService.updateMemberRole(
      req.params.workspaceId,
      req.user!.id,
      req.params.userId,
      assignableRole(role)
    );
    await audit(req.params.workspaceId, req.user!.id, "member.role." + member.role, req.params.userId);

    res.json({ success: true, data: member });
  })
);

/**
 * DELETE /api/workspaces/:workspaceId/members/:userId
 * Remove member from workspace
 */
router.delete(
  "/:workspaceId/members/:userId",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    await WorkspaceService.removeMember(
      req.params.workspaceId,
      req.user!.id,
      req.params.userId
    );
    await audit(req.params.workspaceId, req.user!.id, "member.remove", req.params.userId);
    res.json({ success: true });
  })
);

// ============================================
// WORKSPACE USAGE
// ============================================

/**
 * GET /api/workspaces/:workspaceId/usage
 * Get workspace usage statistics
 */
router.get(
  "/:workspaceId/usage",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const usage = await WorkspaceService.getUsage(
      req.params.workspaceId,
      req.user!.id
    );
    res.json({ success: true, data: usage });
  })
);

// ============================================
// CURRENT WORKSPACE CONTEXT
// ============================================

/**
 * GET /api/workspaces/current
 * Get current workspace context (from header or default)
 */
router.get(
  "/current",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    res.json({ success: true, data: req.workspace });
  })
);

/**
 * POST /api/workspaces/:workspaceId/set-default
 * Set workspace as user's default
 */
router.post(
  "/:workspaceId/set-default",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    // Verify user has access to workspace
    const workspace = await WorkspaceService.getWorkspace(
      req.params.workspaceId,
      req.user!.id
    );

    // Update user's default workspace
    const { userServiceDrizzle } = await import("../services/UserService.drizzle");
    await userServiceDrizzle.setDefaultWorkspace(req.user!.id, workspace.id);

    res.json({ success: true, defaultWorkspaceId: workspace.id });
  })
);

export default router;
