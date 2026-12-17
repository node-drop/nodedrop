import { Router, type Response, type NextFunction } from "express";
import { requireAuth } from "../middleware/auth";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { teams } from "../db/schema/teams";
import { asyncHandler } from "../middleware/errorHandler";
import { AppError } from "../utils/errors";
import { requireWorkspace, type WorkspaceRequest } from "../middleware/workspace";
import { requireEditionFeature } from "../middleware/edition";
import {
  addTeamMember,
  assignWorkflowToTeam,
  clearTeamContext,
  createTeam,
  deleteTeam,
  getTeam,
  getTeamCredentials,
  getTeamMembers,
  getTeamWorkflows,
  getUserTeams,
  removeTeamMember,
  removeWorkflowFromTeam,
  shareCredentialWithTeam,
  switchTeam,
  unshareCredentialFromTeam,
  updateMemberRole,
  updateTeam,
  updateTeamCredentialPermission,
} from "../controllers/team.controller";

const router = Router();

/**
 * Team routes
 * All routes require authentication
 * 
 * Edition behavior:
 * - Community: Teams feature disabled
 * - Cloud: Full team collaboration (Pro+ plans)
 */

// All team routes require the teamCollaboration feature (Cloud Pro+)
const teamFeatureGate = [
  requireEditionFeature('teamCollaboration'),
  asyncHandler(async (req: WorkspaceRequest, _res: Response, next: NextFunction) => {
    const { workspaceId, userRole } = req.workspace!;
    if (userRole === "VIEWER" && !["GET", "HEAD"].includes(req.method) &&
        !["/:id/switch", "/clear-context"].includes(req.route.path)) {
      throw new AppError("Workspace is read-only", 403);
    }
    if (req.params.id) {
      const team = await db.query.teams.findFirst({
        columns: { id: true },
        where: and(eq(teams.id, req.params.id), eq(teams.workspaceId, workspaceId)),
      });
      if (!team) throw new AppError("Team not found", 404);
    }
    next();
  }),
];

// ============================================
// TEAM CRUD ROUTES
// ============================================

/**
 * @swagger
 * /teams:
 *   get:
 *     summary: List teams
 *     description: Get all teams for the current user (Cloud Pro+ only)
 *     tags: [Teams]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *     responses:
 *       200:
 *         description: List of teams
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
 *                     $ref: '#/components/schemas/Team'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Feature not available in current edition
 */
router.get("/", requireAuth, requireWorkspace, teamFeatureGate, getUserTeams);

/**
 * @swagger
 * /teams:
 *   post:
 *     summary: Create team
 *     description: Create a new team (Cloud Pro+ only)
 *     tags: [Teams]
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
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *                 example: Engineering Team
 *               description:
 *                 type: string
 *     responses:
 *       201:
 *         description: Team created
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Feature not available
 */
router.post("/", requireAuth, requireWorkspace, teamFeatureGate, createTeam);

// GET /api/teams/:id - Get team by ID
router.get("/:id", requireAuth, requireWorkspace, teamFeatureGate, getTeam);

// PUT /api/teams/:id - Update team
router.put("/:id", requireAuth, requireWorkspace, teamFeatureGate, updateTeam);

// DELETE /api/teams/:id - Delete team
router.delete("/:id", requireAuth, requireWorkspace, teamFeatureGate, deleteTeam);

// ============================================
// TEAM MEMBER ROUTES
// ============================================

// GET /api/teams/:id/members - Get team members
router.get("/:id/members", requireAuth, requireWorkspace, teamFeatureGate, getTeamMembers);

// POST /api/teams/:id/members - Add member to team
router.post("/:id/members", requireAuth, requireWorkspace, teamFeatureGate, addTeamMember);

// DELETE /api/teams/:id/members/:userId - Remove member from team
router.delete("/:id/members/:userId", requireAuth, requireWorkspace, teamFeatureGate, removeTeamMember);

// PATCH /api/teams/:id/members/:userId/role - Update member role
router.patch("/:id/members/:userId/role", requireAuth, requireWorkspace, teamFeatureGate, updateMemberRole);

// ============================================
// TEAM CREDENTIAL SHARING ROUTES
// ============================================

// GET /api/teams/:id/credentials - Get team credential shares
router.get("/:id/credentials", requireAuth, requireWorkspace, teamFeatureGate, getTeamCredentials);

// POST /api/teams/:id/credentials/:credentialId - Share credential with team
router.post("/:id/credentials/:credentialId", requireAuth, requireWorkspace, teamFeatureGate, shareCredentialWithTeam);

// DELETE /api/teams/:id/credentials/:credentialId - Unshare credential from team
router.delete("/:id/credentials/:credentialId", requireAuth, requireWorkspace, teamFeatureGate, unshareCredentialFromTeam);

// PATCH /api/teams/:id/credentials/:credentialId/permission - Update team credential permission
router.patch("/:id/credentials/:credentialId/permission", requireAuth, requireWorkspace, teamFeatureGate, updateTeamCredentialPermission);

// ============================================
// TEAM CONTEXT ROUTES
// ============================================

// POST /api/teams/:id/switch - Switch to a team context
// Requirements: 13.5 - Update session context without re-authentication
router.post("/:id/switch", requireAuth, requireWorkspace, teamFeatureGate, switchTeam);

// POST /api/teams/clear-context - Clear team context (switch to personal)
// Requirements: 13.5 - Update session context without re-authentication
router.post("/clear-context", requireAuth, requireWorkspace, teamFeatureGate, clearTeamContext);

// ============================================
// TEAM WORKFLOW ROUTES
// ============================================

// GET /api/teams/:id/workflows - Get team workflows
router.get("/:id/workflows", requireAuth, requireWorkspace, teamFeatureGate, getTeamWorkflows);

// PUT /api/teams/:id/workflows/:workflowId - Assign workflow to team
router.put("/:id/workflows/:workflowId", requireAuth, requireWorkspace, teamFeatureGate, assignWorkflowToTeam);

// DELETE /api/teams/:id/workflows/:workflowId - Remove workflow from team
router.delete("/:id/workflows/:workflowId", requireAuth, requireWorkspace, teamFeatureGate, removeWorkflowFromTeam);

export default router;
