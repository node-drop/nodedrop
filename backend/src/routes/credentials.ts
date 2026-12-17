import { Response, Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { 

  requireAuth, 
  validateCredentialSharing 
} from "../middleware/auth";
import {
  WorkspaceRequest,
  requireWorkspace,
  requireWorkspaceRole,
  checkWorkspaceLimit,
} from "../middleware/workspace";
import { AppError } from "../middleware/errorHandler";
import { db } from "../db/client";
import { credentials, workspaceMembers } from "../db/schema";
import { and, eq } from "drizzle-orm";
import type { NextFunction } from "express";
import {
  credentialCreateSchema,
  credentialUpdateSchema,
} from "../utils/validation";

const router = Router();
const canWrite = requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]);

// A share grants use only. Management and raw OAuth tokens remain owner-only.
const owned = asyncHandler(async (req: WorkspaceRequest, _res: Response, next: NextFunction) => {
  const credential = await db.query.credentials.findFirst({
    columns: { id: true },
    where: and(eq(credentials.id, req.params.id), eq(credentials.userId, req.user!.id),
      eq(credentials.workspaceId, req.workspace!.workspaceId)),
  });
  if (!credential) throw new AppError("Credential not found", 404, "CREDENTIAL_NOT_FOUND");
  next();
});

const memberTarget = asyncHandler(async (req: WorkspaceRequest, _res: Response, next: NextFunction) => {
  const target = req.params.userId ?? req.body.userId;
  if (typeof target !== "string" || !target) throw new AppError("User ID is required", 400);
  const member = await db.query.workspaceMembers.findFirst({
    columns: { id: true },
    where: and(eq(workspaceMembers.workspaceId, req.workspace!.workspaceId), eq(workspaceMembers.userId, target)),
  });
  if (!member) throw new AppError("Member not found", 404, "MEMBER_NOT_FOUND");
  next();
});

// Use global credential service instance (shared with NodeLoader)
const getCredentialService = (): import("../services/CredentialService.factory").ICredentialService => {
  if (!global.credentialService) {
    throw new Error("CredentialService not initialized");
  }
  return global.credentialService;
};

/**
 * @swagger
 * /credentials:
 *   get:
 *     summary: List credentials
 *     description: Get all credentials (owned and shared) for the authenticated user
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: type
 *         in: query
 *         description: Filter by credential type
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of credentials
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
 *                     $ref: '#/components/schemas/Credential'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { type } = req.query;
    const workspaceId = req.workspace?.workspaceId;

    // Get owned credentials
    const ownedCredentials = await getCredentialService().getCredentials(
      req.user!.id,
      type as string,
      { workspaceId }
    );

    // For each owned credential, get share information
    const ownedWithShares = await Promise.all(
      ownedCredentials.map(async (cred) => {
        if (!cred.isOwner) return { ...cred, isShared: true };
        try {
          const shares = await getCredentialService().getCredentialShares(
            cred.id,
            req.user!.id,
            req.workspace!.workspaceId
          );
          return {
            ...cred,
            sharedWith: shares.map(s => ({
              id: s.sharedWith.id,
              email: s.sharedWith.email,
              name: s.sharedWith.name,
              permission: s.permission
            })),
            shareCount: shares.length
          };
        } catch {
          // If getting shares fails, just return credential without share info
          return { ...cred, sharedWith: [], shareCount: 0 };
        }
      })
    );

    res.json({
      success: true,
      data: ownedWithShares,
    });
  })
);

/**
 * @swagger
 * /credentials/types:
 *   get:
 *     summary: Get credential types
 *     description: Retrieve all available credential types and their properties
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *     responses:
 *       200:
 *         description: List of credential types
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
 *                     $ref: '#/components/schemas/CredentialType'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/types",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const credentialTypes = getCredentialService().getCredentialTypes();

    // Serialize credential types to evaluate getter functions
    const serializedTypes = credentialTypes.map(type => ({
      ...type,
      properties: type.properties.map((prop: Record<string, unknown>) => {
        const serializedProp: any = { ...prop };

        // Evaluate getter functions for placeholder and default
        if (prop.placeholder !== undefined) {
          serializedProp.placeholder = prop.placeholder;
        }
        if (prop.default !== undefined) {
          serializedProp.default = prop.default;
        }

        return serializedProp;
      })
    }));

    res.json({
      success: true,
      data: serializedTypes,
    });
  })
);

// Get credential type with node context (for default values)
router.get(
  "/types/:typeName/defaults",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { typeName } = req.params;
    const { nodeType } = req.query;

    const credentialType = getCredentialService().getCredentialType(typeName);

    if (!credentialType) {
      throw new AppError("Credential type not found", 404);
    }

    // If nodeType is provided, get node-specific defaults and displayName
    const defaults: Record<string, any> = {};
    const contextualCredentialType = { ...credentialType };

    if (nodeType) {
      // Get node definition to extract credential properties
      const nodeService = global.nodeService;
      if (nodeService) {
        try {
          const nodeDefinition = await nodeService.getNodeDefinition(nodeType as string);

          if (nodeDefinition?.credentials) {
            const credDef = nodeDefinition.credentials.find(
              (c: any) => c.name === typeName
            );

            if (credDef) {
              // Use context-specific displayName if provided
              if (credDef.displayName) {
                contextualCredentialType.displayName = credDef.displayName;
              }

              // Extract default values from node's credential properties
              if (credDef.properties) {
                credDef.properties.forEach((prop: any) => {
                  if (prop.name && prop.value !== undefined) {
                    defaults[prop.name] = prop.value;
                  }
                });
              }
            }
          }
        } catch (error) {
          // Node not found or error getting definition, continue without defaults
          console.warn(`Could not get node definition for ${nodeType}:`, error);
        }
      }
    }

    // Serialize credential type to evaluate getter functions
    const serializedType = {
      ...contextualCredentialType,
      properties: contextualCredentialType.properties.map((prop: Record<string, unknown>) => {
        const serializedProp: any = { ...prop };

        // Evaluate getter functions for placeholder and default
        if (prop.placeholder !== undefined) {
          serializedProp.placeholder = prop.placeholder;
        }
        if (prop.default !== undefined) {
          serializedProp.default = prop.default;
        }

        return serializedProp;
      })
    };

    res.json({
      success: true,
      data: {
        credentialType: serializedType,
        defaults,
      },
    });
  })
);

// Get expiring credentials
router.get(
  "/expiring/:days?",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const warningDays = parseInt(req.params.days || "7");

    if (isNaN(warningDays) || warningDays < 1) {
      throw new AppError("Warning days must be a positive number", 400);
    }

    const expiringCredentials =
      await getCredentialService().getExpiringCredentials(
        req.user!.id,
        warningDays, { workspaceId: req.workspace!.workspaceId }
      );

    res.json({
      success: true,
      data: expiringCredentials,
    });
  })
);

// Get access token for Google Picker API
// MUST come before /:id route to avoid being caught by generic ID matcher
router.get(
  "/:id/access-token",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;

    // Get credential
    const credential = await getCredentialService().getCredential(
      id,
      req.user!.id, { workspaceId: req.workspace!.workspaceId }
    );

    if (!credential) {
      throw new AppError("Credential not found", 404);
    }

    // Check if it's a Google OAuth credential
    if (credential.type !== "googleOAuth2") {
      throw new AppError("Only Google OAuth credentials support access tokens", 400);
    }

    // Get access token from credential data
    const accessToken = credential.data?.accessToken;
    if (!accessToken) {
      throw new AppError("No access token found in credential", 400);
    }

    res.set("Cache-Control", "no-store");
    res.json({
      success: true,
      accessToken,
    });
  })
);

/**
 * @swagger
 * /credentials/{id}:
 *   get:
 *     summary: Get credential by ID
 *     description: Retrieve a specific credential (without decrypted data)
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Credential ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Credential details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Credential'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Credential not found
 */
router.get(
  "/shared-with-me",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const sharedCredentials = await getCredentialService().getSharedCredentials(
      req.user!.id, { workspaceId: req.workspace!.workspaceId }
    );

    res.json({
      success: true,
      data: sharedCredentials,
    });
  })
);

router.get(
  "/:id",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;

    const credential = await getCredentialService().getCredential(
      id,
      req.user!.id, { workspaceId: req.workspace!.workspaceId }
    );

    if (!credential) {
      throw new AppError("Credential not found", 404);
    }

    // Don't return decrypted data in GET requests for security
    const { data: _data, ...credentialWithoutData } = credential;

    res.json({
      success: true,
      data: credentialWithoutData,
    });
  })
);

// Credential material is resolved only by server-side execution services.

/**
 * @swagger
 * /credentials:
 *   post:
 *     summary: Create credential
 *     description: Create a new credential
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateCredentialRequest'
 *           example:
 *             name: My API Key
 *             type: httpBasicAuth
 *             data:
 *               username: myuser
 *               password: mypassword
 *     responses:
 *       201:
 *         description: Credential created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Credential'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.post(
  "/",
  requireAuth,
  requireWorkspace,
  canWrite,
  checkWorkspaceLimit("credential"),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const validatedData = credentialCreateSchema.parse(req.body);
    const workspaceId = req.workspace?.workspaceId;

    const credential = await getCredentialService().createCredential(
      req.user!.id,
      validatedData.name,
      validatedData.type,
      validatedData.data,
      validatedData.expiresAt,
      { workspaceId }
    );

    // Don't return decrypted data
    const { data: _data, ...credentialWithoutData } = credential;

    res.status(201).json({
      success: true,
      data: credentialWithoutData,
    });
  })
);

/**
 * @swagger
 * /credentials/{id}:
 *   put:
 *     summary: Update credential
 *     description: Update an existing credential
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Credential ID
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateCredentialRequest'
 *     responses:
 *       200:
 *         description: Credential updated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Credential'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Credential not found
 */
router.put(
  "/:id",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;
    const validatedData = credentialUpdateSchema.parse(req.body);

    const credential = await getCredentialService().updateCredential(
      id,
      req.user!.id,
      {
        name: validatedData.name,
        data: validatedData.data,
        expiresAt: validatedData.expiresAt,
      }, req.workspace!.workspaceId
    );

    // Don't return decrypted data
    const { data: _data, ...credentialWithoutData } = credential;

    res.json({
      success: true,
      data: credentialWithoutData,
    });
  })
);

/**
 * @swagger
 * /credentials/{id}:
 *   delete:
 *     summary: Delete credential
 *     description: Delete a credential permanently
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Credential ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Credential deleted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Credential not found
 */
router.delete(
  "/:id",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;

    await getCredentialService().deleteCredential(id, req.user!.id, req.workspace!.workspaceId);

    res.json({
      success: true,
      message: "Credential deleted successfully",
    });
  })
);

/**
 * @swagger
 * /credentials/test:
 *   post:
 *     summary: Test credential
 *     description: Test if credential data is valid before saving
 *     tags: [Credentials]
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
 *               - type
 *               - data
 *             properties:
 *               type:
 *                 type: string
 *                 description: Credential type
 *               data:
 *                 type: object
 *                 description: Credential data to test
 *     responses:
 *       200:
 *         description: Test result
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
 *                     valid:
 *                       type: boolean
 *                     message:
 *                       type: string
 *       400:
 *         description: Invalid credential data
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.post(
  "/test",
  requireAuth,
  requireWorkspace,
  canWrite,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { type, data } = req.body;

    if (!type || !data) {
      throw new AppError("Credential type and data are required", 400);
    }

    const testResult = await getCredentialService().testCredential(type, data);

    res.json({
      success: true,
      data: testResult,
    });
  })
);

// Test a saved credential (for OAuth credentials that don't have tokens in the form)
router.post(
  "/test-saved",
  requireAuth,
  requireWorkspace,
  canWrite,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { credentialId } = req.body;

    if (!credentialId) {
      throw new AppError("Credential ID is required", 400);
    }

    // Get the credential from database
    const credential = await getCredentialService().getCredential(
      credentialId,
      req.user!.id, { workspaceId: req.workspace!.workspaceId }
    );

    if (!credential) {
      throw new AppError("Credential not found", 404);
    }

    // Test the credential with its saved data (includes tokens)
    const testResult = await getCredentialService().testCredential(
      credential.type,
      credential.data
    );

    res.json({
      success: true,
      data: testResult,
    });
  })
);

// Rotate a credential
router.post(
  "/:id/rotate",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;
    const { data } = req.body;

    if (!data) {
      throw new AppError("New credential data is required", 400);
    }

    const rotatedCredential = await getCredentialService().rotateCredential(
      id,
      req.user!.id,
      data, req.workspace!.workspaceId
    );

    // Don't return decrypted data
    const { data: _credentialData, ...credentialWithoutData } =
      rotatedCredential;

    res.json({
      success: true,
      data: credentialWithoutData,
      message: "Credential rotated successfully",
    });
  })
);

// ============================================
// CREDENTIAL SHARING ROUTES
// ============================================

// Get credentials shared WITH me

// Get shares for a specific credential (who has access)
router.get(
  "/:id/shares",
  requireAuth,
  requireWorkspace,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;

    const shares = await getCredentialService().getCredentialShares(
      id,
      req.user!.id,
      req.workspace!.workspaceId
    );

    res.json({
      success: true,
      data: shares,
    });
  })
);

/**
 * @swagger
 * /credentials/{id}/share:
 *   post:
 *     summary: Share credential
 *     description: Share a credential with another user
 *     tags: [Credentials]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: id
 *         in: path
 *         required: true
 *         description: Credential ID
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *             properties:
 *               userId:
 *                 type: string
 *                 description: User ID to share with
 *               permission:
 *                 type: string
 *                 enum: [USE, VIEW, EDIT]
 *                 default: USE
 *                 description: Permission level
 *     responses:
 *       201:
 *         description: Credential shared
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                 message:
 *                   type: string
 *       400:
 *         description: Invalid request
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Credential not found
 */
router.post(
  "/:id/share",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  memberTarget,
  validateCredentialSharing, // Validates target user has active session (Requirements: 13.3)
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;
    const { userId, permission = "USE" } = req.body;

    if (!userId) {
      throw new AppError("User ID is required", 400);
    }

    if (!["USE", "VIEW", "EDIT"].includes(permission)) {
      throw new AppError("Invalid permission. Must be USE, VIEW, or EDIT", 400);
    }

    const share = await getCredentialService().shareCredential(
      id,
      req.user!.id,
      req.workspace!.workspaceId,
      userId,
      permission
    );

    res.status(201).json({
      success: true,
      data: share,
      message: "Credential shared successfully",
    });
  })
);

// Update share permission
router.put(
  "/:id/share/:userId",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  memberTarget,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id, userId } = req.params;
    const { permission } = req.body;

    if (!permission || !["USE", "VIEW", "EDIT"].includes(permission)) {
      throw new AppError("Invalid permission. Must be USE, VIEW, or EDIT", 400);
    }

    const updatedShare = await getCredentialService().updateSharePermission(
      id,
      req.user!.id,
      req.workspace!.workspaceId,
      userId,
      permission
    );

    res.json({
      success: true,
      data: updatedShare,
      message: "Permission updated successfully",
    });
  })
);

// Unshare credential (revoke access)
router.delete(
  "/:id/share/:userId",
  requireAuth,
  requireWorkspace,
  canWrite,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id, userId } = req.params;

    await getCredentialService().unshareCredential(
      id,
      req.user!.id,
      req.workspace!.workspaceId,
      userId
    );

    res.json({
      success: true,
      message: "Access revoked successfully",
    });
  })
);

// ============================================
// CREDENTIAL TEAM SHARING ROUTES
// ============================================

// Get teams a credential is shared with
router.get(
  "/:id/teams",
  requireAuth,
  requireWorkspace,
  owned,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id } = req.params;

    // Import TeamService
    const { TeamService } = await import("../services/TeamService");

    const shares = await TeamService.getCredentialTeamShares(
      id,
      req.user!.id,
      req.workspace!.workspaceId
    );

    res.json({
      success: true,
      data: shares,
    });
  })
);

export default router;

