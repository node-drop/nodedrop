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
import { APIError } from "better-auth/api";
import { consumeSignupProof, registrationEnabled, signupCookie } from "../cloud/registration";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins/admin";
import { db } from "../db/client";
import * as schema from "../db/schema/auth";
import { cloud } from "../cloud/domains";
import { ensurePersonalWorkspace, provisionPersonalWorkspace, type WorkspaceTransaction } from "../cloud/personal-workspace";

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
const createAuth = (signup?: { tx: WorkspaceTransaction; email: string; slug: string }) => betterAuth({
  secret: process.env.BETTER_AUTH_SECRET,
  
  database: drizzleAdapter(signup?.tx ?? db, {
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
        type: "boolean",
        input: false,
        defaultValue: true
      }
    }
  },
  
  // Email and password authentication configuration
  emailAndPassword: {
    disableSignUp: !registrationEnabled() || (!!cloud && !signup),
    enabled: true,
    // Cloud verifies before the account exists. Keep existing users able to sign in.
    requireEmailVerification: false,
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
    // Supply the __Host- prefix ourselves. Better Auth otherwise prepends
    // __Secure- and prevents the browser enforcing the host-only prefix.
    ...(cloud ? {
      cookiePrefix: "__Host-nd_cloud",
      useSecureCookies: false,
      defaultCookieAttributes: { secure: true, httpOnly: true, path: "/", sameSite: "lax" as const }
    } : { cookiePrefix: "nd_auth", useSecureCookies: process.env.NODE_ENV === "production" })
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
  // Public users own their workspace without receiving a platform admin role.
  plugins: [
    admin({ defaultRole: "user" })
  ],
  
  // Trust host header for proxy setups
  trustedOrigins: cloud ? async (request?: Request) => {
    if (!cloud) return [];
    const host = cloud.host(request?.headers.get("host") ?? undefined);
    return host?.kind === "workspace" ? [cloud.login, cloud.origin(host.slug)] : [cloud.login];
  } : (process.env.CORS_ORIGIN || "http://localhost:3000").split(",").map(value => value.trim()),
  
  // Database hooks for user lifecycle events
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          if (!cloud) return;
          if (!signup || signup.email !== user.email.toLowerCase()) {
            throw new APIError("FORBIDDEN", { code: "VERIFY_EMAIL_FIRST", message: "Verify your email first." });
          }
          return { data: { ...user, emailVerified: true, role: "user" } };
        },
        after: async (user) => {
          // Create a default workspace for new users
          if (signup) await provisionPersonalWorkspace(signup.tx, user.id, signup.slug);
          else await ensurePersonalWorkspace(user.id);
        },
      },
    },
  },
});

export const auth = createAuth();

// Return the session cookie only after both the account and its chosen address commit.
// Better Auth converts API errors into responses, so roll those back explicitly.
export async function cloudSignup(request: Request, email: string, slug: string, proof: unknown) {
  try {
    return await db.transaction(async tx => {
      if (!await consumeSignupProof(tx, email, proof)) {
        return Response.json({ code: "VERIFY_EMAIL_FIRST", message: "Verify your email again to finish signup." }, { status: 403 });
      }
      const response = await createAuth({ tx, email, slug }).handler(request);
      if (!response.ok) throw response;
      response.headers.append("Set-Cookie", signupCookie + "=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict");
      response.headers.append("Set-Cookie", "__Host-nd_next=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax");
      return response;
    });
  } catch (error) {
    if (error instanceof Response) {
      // A late workspace conflict can occur after Better Auth prepares the
      // session cookie. The transaction rolled back, so no cookie may escape.
      const headers = new Headers(error.headers);
      headers.delete("set-cookie");
      return new Response(error.body, { status: error.status, headers });
    }
    throw error;
  }
}

/**
 * Type inference for better-auth session
 */
export type AuthSession = typeof auth.$Infer.Session;
export type AuthUser = typeof auth.$Infer.Session.user;
