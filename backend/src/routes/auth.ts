import { auditAccount } from "../services/WorkspaceAudit";
/**
 * Authentication Routes
 * 
 * This module provides authentication endpoints using better-auth.
 * It mounts better-auth routes at /api/auth/* and provides custom endpoints
 * for API compatibility.
 * 
 * Requirements: 15.1, 15.2, 12.1, 12.4, 11.1, 11.5, 6.1, 6.2, 6.3, 6.4, 6.5, 14.1, 14.2, 14.3, 14.4
 */

import { Router, Request, Response, NextFunction } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth, cloudSignup } from "../config/auth";
import { cloud, workspaceLabel } from "../cloud/domains";
import {
  registrationEmail, registrationEnabled, sendSignupCode, signupCookie, verifySignupCode,
} from "../cloud/registration";
import { workspaceAddressAvailable } from "../cloud/personal-workspace";
import rateLimit from "express-rate-limit";
import { requireAuth, requireRole, AuthenticatedRequest } from "../middleware/auth";
import { asyncHandler, AppError } from "../middleware/errorHandler";
import { ApiResponse } from "../types/api";
import { checkSetupStatus } from "../utils/setup";
import { mapBetterAuthError } from "../utils/auth-error-mapper";
import { userServiceDrizzle } from "../services/UserService.drizzle";
import {
  loginRateLimiter,
  registrationRateLimiter,
  passwordResetRateLimiter
} from "../rate-limit/auth-rate-limiters";

const router = Router();

/**
 * @swagger
 * /auth:
 *   get:
 *     summary: Get auth endpoints info
 *     description: Returns available authentication endpoints
 *     tags: [Authentication]
 *     responses:
 *       200:
 *         description: List of auth endpoints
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
 *                     message:
 *                       type: string
 *                     endpoints:
 *                       type: object
 */
router.get("/", (_req: Request, res: Response) => {
  const response: ApiResponse = {
    success: true,
    data: {
      message: "Authentication API",
      endpoints: {
        // better-auth endpoints
        signIn: "POST /api/auth/sign-in/email",
        signUp: "POST /api/auth/sign-up/email",
        signOut: "POST /api/auth/sign-out",
        session: "GET /api/auth/get-session",
        // Custom password reset endpoints
        forgotPassword: "POST /api/auth/request-password-reset",
        resetPassword: "POST /api/auth/reset-password",
        // Custom endpoints
        me: "GET /api/auth/me",
        setupStatus: "GET /api/auth/setup-status",
        // Admin endpoints (requires ADMIN role)
        adminRevokeSessions: "POST /api/auth/admin/revoke-sessions/:userId",
        adminDeactivateUser: "POST /api/auth/admin/deactivate-user/:userId",
        adminReactivateUser: "POST /api/auth/admin/reactivate-user/:userId"
      }
    }
  };
  res.json(response);
});

/**
 * @swagger
 * /auth/setup-status:
 *   get:
 *     summary: Check setup status
 *     description: Check if the system needs initial setup (first user registration)
 *     tags: [Authentication]
 *     responses:
 *       200:
 *         description: Setup status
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
 *                     needsSetup:
 *                       type: boolean
 *                     hasUsers:
 *                       type: boolean
 */
router.get(
  "/setup-status",
  asyncHandler(async (req: Request, res: Response) => {
    const status = cloud ? { needsSetup: false, isComplete: true } : await checkSetupStatus();
    
    const response: ApiResponse = {
      success: true,
      data: { ...status, registrationEnabled: registrationEnabled() }
    };
    
    res.json(response);
  })
);

/**
 * @swagger
 * /auth/me:
 *   get:
 *     summary: Get current user
 *     description: Returns the authenticated user's profile information
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Current user data
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/User'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: User not found
 */
router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    // Fetch full user data from database using Drizzle
    const user = await userServiceDrizzle.getUserById(req.user!.id);

    if (!user) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    const response: ApiResponse = {
      success: true,
      data: user
    };

    res.json(response);
  })
);


/**
 * @swagger
 * /auth/sign-in/email:
 *   post:
 *     summary: Sign in with email
 *     description: Authenticate user with email and password
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: user@example.com
 *               password:
 *                 type: string
 *                 format: password
 *                 example: mypassword123
 *     responses:
 *       200:
 *         description: Login successful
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
 *                     user:
 *                       $ref: '#/components/schemas/User'
 *                     session:
 *                       type: object
 *       400:
 *         description: Invalid credentials
 *       429:
 *         description: Too many login attempts
 */

/**
 * @swagger
 * /auth/sign-up/email:
 *   post:
 *     summary: Sign up with email
 *     description: Register a new user account
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *               - name
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: newuser@example.com
 *               password:
 *                 type: string
 *                 format: password
 *                 minLength: 8
 *                 example: securepassword123
 *               name:
 *                 type: string
 *                 example: John Doe
 *     responses:
 *       201:
 *         description: Registration successful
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
 *                     user:
 *                       $ref: '#/components/schemas/User'
 *       400:
 *         description: Validation error or email already exists
 *       429:
 *         description: Too many registration attempts
 */

/**
 * @swagger
 * /auth/sign-out:
 *   post:
 *     summary: Sign out
 *     description: End the current user session
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logout successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 */

// Better Auth owns both reset endpoints, password hashing and session revocation.
router.post("/request-password-reset", passwordResetRateLimiter, (_req, res, next) => {
  if (!process.env.SMTP_HOST?.trim()) {
    res.status(503).json({ message: "Password recovery is unavailable. Contact the administrator." });
    return;
  }
  next();
});

/**
 * POST /api/auth/admin/revoke-sessions/:userId - Revoke all sessions for a user
 * Admin-only endpoint to invalidate all active sessions for a target user.
 * 
 * Requirements: 7.5
 */
router.post(
  "/admin/revoke-sessions/:userId",
  requireAuth,
  requireRole(["admin"]),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { userId } = req.params;

    // Validate userId is provided
    if (!userId || typeof userId !== "string") {
      throw new AppError("User ID is required", 400, "VALIDATION_ERROR");
    }

    // Check if target user exists using Drizzle
    const targetUser = await userServiceDrizzle.getUserById(userId);

    if (!targetUser) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    // Prevent admin from revoking their own sessions via this endpoint
    if (targetUser.id === req.user!.id) {
      throw new AppError(
        "Cannot revoke your own sessions via this endpoint. Use sign-out instead.",
        400,
        "CANNOT_REVOKE_SELF"
      );
    }

    // Delete all sessions for the target user using Drizzle
    const revokedCount = await userServiceDrizzle.deleteUserSessions(userId);
    await auditAccount(req.user!.id, userId, "revoke");

    const response: ApiResponse = {
      success: true,
      data: {
        message: `Successfully revoked ${revokedCount} session(s) for user ${targetUser.email}`,
        revokedCount: revokedCount,
        userId: targetUser.id,
        userEmail: targetUser.email
      }
    };

    res.json(response);
  })
);

/**
 * POST /api/auth/admin/deactivate-user/:userId - Deactivate a user and revoke sessions
 * Admin-only endpoint to deactivate a user account and invalidate all their sessions.
 * 
 * Requirements: 7.5
 */
router.post(
  "/admin/deactivate-user/:userId",
  requireAuth,
  requireRole(["admin"]),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { userId } = req.params;

    // Validate userId is provided
    if (!userId || typeof userId !== "string") {
      throw new AppError("User ID is required", 400, "VALIDATION_ERROR");
    }

    // Check if target user exists using Drizzle
    const targetUser = await userServiceDrizzle.getUserById(userId);

    if (!targetUser) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    // Prevent admin from deactivating themselves
    if (targetUser.id === req.user!.id) {
      throw new AppError(
        "Cannot deactivate your own account",
        400,
        "CANNOT_DEACTIVATE_SELF"
      );
    }

    // Deactivate user and delete all their sessions
    const updatedUser = await userServiceDrizzle.deactivateUser(userId);
    const revokedSessionCount = await userServiceDrizzle.deleteUserSessions(userId);
    await auditAccount(req.user!.id, userId, "deactivate");

    const response: ApiResponse = {
      success: true,
      data: {
        message: `Successfully deactivated user ${targetUser.email} and revoked ${revokedSessionCount} session(s)`,
        userId: updatedUser!.id,
        userEmail: updatedUser!.email,
        active: updatedUser!.active,
        revokedSessionCount: revokedSessionCount
      }
    };

    res.json(response);
  })
);

/**
 * POST /api/auth/admin/reactivate-user/:userId - Reactivate a deactivated user
 * Admin-only endpoint to reactivate a previously deactivated user account.
 * 
 * Requirements: 7.5
 */
router.post(
  "/admin/reactivate-user/:userId",
  requireAuth,
  requireRole(["admin"]),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { userId } = req.params;

    // Validate userId is provided
    if (!userId || typeof userId !== "string") {
      throw new AppError("User ID is required", 400, "VALIDATION_ERROR");
    }

    // Check if target user exists using Drizzle
    const targetUser = await userServiceDrizzle.getUserById(userId);

    if (!targetUser) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    if (targetUser.active) {
      throw new AppError("User is already active", 400, "USER_ALREADY_ACTIVE");
    }

    // Reactivate user using Drizzle
    const updatedUser = await userServiceDrizzle.activateUser(userId);
    await auditAccount(req.user!.id, userId, "reactivate");

    const response: ApiResponse = {
      success: true,
      data: {
        message: `Successfully reactivated user ${targetUser.email}`,
        userId: updatedUser!.id,
        userEmail: updatedUser!.email,
        active: updatedUser!.active
      }
    };

    res.json(response);
  })
);

/**
 * Rate limiting middleware for better-auth sign-in endpoint
 * Applied before the better-auth handler for login requests
 * 
 * Requirements: 14.1, 14.4
 */
router.post("/sign-in/*", loginRateLimiter);

/**
 * Rate limiting middleware for better-auth sign-up endpoint
 * Applied before the better-auth handler for registration requests
 * 
 * Requirements: 14.2, 14.4
 */
router.post("/sign-up/*", registrationRateLimiter);

if (cloud) {
  router.get("/workspace-availability",
    rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!registrationEnabled()) return res.sendStatus(404);
      const available = await workspaceAddressAvailable(req.query.slug);
      return res.json({ available });
    }),
  );

  const loginOrigin = cloud.login;
  const requireRegistration = (req: Request, res: Response, next: NextFunction) => {
    if (!registrationEnabled()) return res.status(403).json({ message: "Registration is currently closed." });
    if (req.headers.origin !== loginOrigin || !req.is("application/json")) return res.sendStatus(403);
    next();
  };
  const limit = (max: number, windowMs: number) => rateLimit({
    max, windowMs, standardHeaders: true, legacyHeaders: false,
    message: { message: "Too many attempts. Please try again later." },
  });
  router.post("/registration/send-code", requireRegistration, limit(15, 3_600_000), asyncHandler(sendSignupCode));
  router.post("/registration/verify-code", requireRegistration, limit(40, 600_000), asyncHandler(verifySignupCode));

  router.post("/sign-up/email", requireRegistration, asyncHandler(async (req: Request, res: Response) => {
    const slug = req.body?.workspaceSlug;
    const email = registrationEmail(req.body?.email);
    if (!email || typeof req.body?.name !== "string" || !req.body.name.trim() || req.body.name.length > 128) {
      return res.status(400).json({ message: "Enter a valid email address and name." });
    }
    if (!workspaceLabel(slug)) {
      return res.status(400).json({ code: "INVALID_WORKSPACE_ADDRESS", message: "Choose a valid workspace address." });
    }
    await toNodeHandler((request: globalThis.Request) => cloudSignup(request, email, slug, req.cookies?.[signupCookie]))(req, res);
  }));
}

/**
 * Custom sign-out handler to ensure proper session cleanup
 * 
 * This handler wraps better-auth's sign-out to add logging and ensure
 * the session is properly deleted from the database.
 * 
 * Requirements: 15.1, 7.4
 */
router.post("/sign-out", async (req: Request, res: Response) => {
  try {
    // Better Auth revokes the current session and clears the matching secure cookie.
    await toNodeHandler(auth)(req, res);
  } catch (error) {
    console.error("[Auth] Error in sign-out handler");
    
    // Even on error, try to clear cookies
    const prefix = process.env.CLOUD_BASE_DOMAIN ? "__Host-nd_cloud"
      : process.env.NODE_ENV === "production" ? "__Secure-nd_auth" : "nd_auth";
    for (const suffix of ["session_token", "session_data"]) {
      res.clearCookie(prefix + "." + suffix, { path: "/", secure: prefix !== "nd_auth", httpOnly: true, sameSite: "lax" });
    }
    
    // Map better-auth errors to ApiResponse format
    const mappedError = mapBetterAuthError(error);
    
    res.status(mappedError.statusCode).json({
      success: false,
      error: {
        code: mappedError.code,
        message: mappedError.message,
        ...(mappedError.details && { details: mappedError.details })
      }
    } as ApiResponse);
  }
});

/**
 * better-auth route handler
 * 
 * This handles all better-auth routes including:
 * - POST /api/auth/sign-in/email - Email/password login
 * - POST /api/auth/sign-out - Logout
 * - GET /api/auth/get-session - Get current session
 * 
 * Requirements: 15.1
 */
router.all("/*", async (req: Request, res: Response) => {
  try {
    
    // Convert Express request/response to Node handler format
    const handler = toNodeHandler(auth);
    await handler(req, res);
  } catch (error) {
    console.error("[Auth] Authentication handler failed");
    
    // Map better-auth errors to ApiResponse format
    const mappedError = mapBetterAuthError(error);
    
    res.status(mappedError.statusCode).json({
      success: false,
      error: {
        code: mappedError.code,
        message: mappedError.message,
        ...(mappedError.details && { details: mappedError.details })
      }
    } as ApiResponse);
  }
});

export { router as authRoutes };
