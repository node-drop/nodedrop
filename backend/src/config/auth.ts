/**
 * better-auth Configuration
 * 
 * This module configures the better-auth instance with Drizzle adapter,
 * email/password authentication, session management, and rate limiting.
 * 
 * Requirements: 3.1, 7.1, 7.2, 14.1
 */

import "./production";
import { createResetMailer, resetPasswordTokenExpiresIn } from "../services/reset-mailer";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins/admin";
import { db } from "../db/client";
import * as schema from "../db/schema/auth";
import { workspaces, workspaceMembers } from "../db/schema/workspace";
import { eq } from "drizzle-orm";
import { isCommunity } from "./edition";
import { COMMUNITY_EDITION_LIMITS, WORKSPACE_PLANS } from "@nodedrop/types";

/**
 * Generate a URL-friendly slug from a string
 */
function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .substring(0, 50);
}

/**
 * Create a default workspace for a new user
 */
async function createDefaultWorkspace(userId: string, userName: string | null, _userEmail: string): Promise<void> {
  try {
    const workspaceName = userName ? `${userName}'s Workspace` : "My Workspace";
    let slug = generateSlug(workspaceName);
    
    // Ensure slug is unique by appending random suffix if needed
    const existingWorkspace = await db.query.workspaces.findFirst({
      where: eq(workspaces.slug, slug)
    });
    if (existingWorkspace) {
      slug = `${slug}-${Math.random().toString(36).substring(2, 8)}`;
    }

    // Use community edition limits (unlimited) or cloud free plan limits
    const planLimits = isCommunity() ? COMMUNITY_EDITION_LIMITS : WORKSPACE_PLANS.free;

    // Create workspace
    const workspaceResult = await db.insert(workspaces).values({
      name: workspaceName,
      slug,
      ownerId: userId,
      plan: "free",
      maxMembers: planLimits.maxMembers,
      maxWorkflows: planLimits.maxWorkflows,
      maxExecutionsPerMonth: planLimits.maxExecutionsPerMonth,
      maxCredentials: planLimits.maxCredentials,
    }).returning();

    const workspace = workspaceResult[0];

    // Add user as workspace member with OWNER role
    await db.insert(workspaceMembers).values({
      workspaceId: workspace.id,
      userId: userId,
      role: "owner",
    });

    // Set as user's default workspace
    await db.update(schema.users)
      .set({ defaultWorkspaceId: workspace.id })
      .where(eq(schema.users.id, userId));

  } catch {
    console.error("[Auth] Failed to create default workspace");
    // Don't throw - user creation should still succeed even if workspace creation fails
  }
}

/**
 * Session expiration time in seconds (7 days)
 */
const SESSION_EXPIRATION_SECONDS = 60 * 60 * 24 * 7; // 7 days

/**
 * Session update age in seconds (24 hours)
 * Sessions are refreshed if they're older than this
 */
const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // 24 hours

/**
 * Cookie cache max age in seconds (5 minutes)
 */
const COOKIE_CACHE_MAX_AGE_SECONDS = 60 * 5; // 5 minutes

/**
 * Rate limiting configuration
 * Note: Better Auth's built-in rate limiting applies to ALL endpoints including get-session.
 * Since get-session fires on every tab focus, we need high limits here.
 * Sensitive endpoints (login/signup/password-reset) have their own stricter rate limiters
 * defined in auth-rate-limiters.ts
 */
const RATE_LIMIT_WINDOW_SECONDS = 60; // 1 minute window
const RATE_LIMIT_MAX_REQUESTS = 100; // 100 requests per minute (handles multiple tabs)

/**
 * better-auth instance configured with:
 * - Drizzle adapter for PostgreSQL
 * - Email/password authentication
 * - 7-day session expiration
 * - httpOnly cookies (secure in production)
 * - Rate limiting
 * - Custom role plugin for ADMIN/USER assignment
 */
export const auth = betterAuth({
  secret: process.env.BETTER_AUTH_SECRET,
  
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
    }
  }),
  
  // User model configuration
  user: {
    additionalFields: {
      role: {
        type: "string",
        input: false,
        defaultValue: "user"
      },
      active: {
        input: false,
        type: "boolean",
        defaultValue: true
      }
    }
  },
  
  // Email and password authentication configuration
  emailAndPassword: {
    disableSignUp: process.env.DISABLE_REGISTRATION === "true",
    enabled: true,
    requireEmailVerification: false, // Can enable later
    minPasswordLength: 8,
    maxPasswordLength: 128,
    sendResetPassword: createResetMailer(process.env),
    resetPasswordTokenExpiresIn,
    revokeSessionsOnPasswordReset: true,
  },
  
  // Session configuration - 7 day expiration per Requirements 7.1, 7.2
  session: {
    expiresIn: SESSION_EXPIRATION_SECONDS,
    updateAge: SESSION_UPDATE_AGE_SECONDS,
    // Cookie cache disabled to ensure logout properly invalidates sessions
    // When enabled, cached sessions could persist for up to maxAge after logout
    cookieCache: {
      enabled: false,
      maxAge: COOKIE_CACHE_MAX_AGE_SECONDS
    }
  },
  
  // Advanced cookie and security settings
  advanced: {
    cookiePrefix: "nd_auth",
    useSecureCookies: process.env.NODE_ENV === "production"
  },
  
  // Rate limiting configuration per Requirements 14.1
  rateLimit: {
    enabled: process.env.RATE_LIMIT_ENABLED !== "false",
    window: RATE_LIMIT_WINDOW_SECONDS,
    max: RATE_LIMIT_MAX_REQUESTS
  },
  
  // OAuth providers configuration (disabled by default) per Requirements 8.1, 8.5
  // These can be enabled by setting the appropriate environment variables
  socialProviders: {
    // Google OAuth - disabled by default
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET
      }
    } : {}),
    
    // GitHub OAuth - disabled by default
    ...(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET ? {
      github: {
        clientId: process.env.GITHUB_CLIENT_ID,
        clientSecret: process.env.GITHUB_CLIENT_SECRET
      }
    } : {})
  },
  
  // Admin plugin for role management
  plugins: [
    admin()
  ],
  
  // Trust host header for proxy setups
  trustedOrigins: (process.env.CORS_ORIGIN || "http://localhost:3000").split(",").map(value => value.trim()),
  
  // Database hooks for user lifecycle events
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          // Create a default workspace for new users
          await createDefaultWorkspace(user.id, user.name, user.email);
        },
      },
    },
  },
});

/**
 * Type inference for better-auth session
 */
export type AuthSession = typeof auth.$Infer.Session;
export type AuthUser = typeof auth.$Infer.Session.user;
