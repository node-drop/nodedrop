import { getRedisClient } from "../config/redis"
import { credentialKey, decryptCredential, encryptCredential } from "../utils/credentialCipher"
import { cloud } from "../cloud/domains"
import { Router, Response } from "express"
import { oauthProviderRegistry } from "../oauth/OAuthProviderRegistry"

import { AppError } from "../utils/errors"
import { logger } from "../utils/logger"
import * as crypto from "crypto"
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from "../middleware/workspace"
import { requireAuth } from "../middleware/auth"

const router = Router()
const canManage = [requireAuth, requireWorkspace, requireWorkspaceRole(["OWNER","ADMIN","MEMBER"])]
// Use the global credential service instance (has core credentials registered)
const getCredentialService = () => global.credentialService

interface OAuthSession {
  provider: string
  clientId: string
  clientSecret: string
  credentialName: string
  credentialType: string
  userId: string
  credentialId?: string
  workspaceId: string
  scopes?: string[]
  expiresAt: number
  redirectUri: string
}

function oauthRedirect(req: WorkspaceRequest) {
  const host = cloud?.host(req.headers.host)
  if (cloud && host?.kind !== "workspace") throw new AppError("Workspace required", 403)
  const origin = cloud && host?.kind === "workspace"
    ? cloud.origin(host.slug) : process.env.FRONTEND_URL || "http://localhost:3000"
  return origin + "/oauth/callback"
}

// Store only ciphertext, with a short TTL. The key binds the state to this
// caller and workspace. A different API replica can complete the callback.
function sessionKey(state: string, user: string, workspace: string) {
  return "nodedrop:oauth:" + crypto.createHash("sha256")
    .update(JSON.stringify([state, user, workspace])).digest("hex")
}

/**
 * Generic OAuth authorization endpoint
 * Works with any registered OAuth provider
 */
router.post("/oauth/:provider/authorize", ...canManage, async (req: WorkspaceRequest, res: Response, next) => {
  try {
    const { provider } = req.params
    const workspaceId = req.workspace!.workspaceId
    const { credentialId, services, useCustomScopes, customScopes } = req.body
    if (req.body.workspaceId && req.body.workspaceId !== workspaceId) throw new AppError("Workspace mismatch", 403)
    const existing = credentialId && await getCredentialService().getCredential(credentialId, req.user!.id, {workspaceId})
    if (credentialId && existing?.userId !== req.user!.id) throw new AppError("Credential not found", 404)
    const { clientId, clientSecret } = existing?.data ?? req.body
    const credentialName = existing?.name ?? req.body.credentialName
    const credentialType = existing?.type ?? req.body.credentialType
    if (!clientId || !clientSecret || !credentialType) throw new AppError("OAuth credentials required", 400)
    const definition = getCredentialService().getCredentialType(credentialType)
    if (!definition || definition.oauthProvider !== provider) throw new AppError("Provider mismatch", 400)

    // Get OAuth provider
    const oauthProvider = oauthProviderRegistry.get(provider)
    if (!oauthProvider) {
      throw new AppError(`OAuth provider '${provider}' not found`, 400)
    }

    // Get user ID from authenticated request
    const userId = req.user!.id

    // Generate state for CSRF protection
    const state = crypto.randomBytes(32).toString("hex")

    // Determine scopes
    let scopes = oauthProvider.scopes
    if (useCustomScopes === "true" && customScopes) {
      scopes = (customScopes as string).split(",").map(s => s.trim())
    } else if (services) {
      // Service-specific scopes (for Google, Microsoft, etc.)
      // Handle both single service and multiple services
      const serviceList = Array.isArray(services) ? services.map(s => String(s)) : (services as string).split(",")
      scopes = getScopesForServices(provider, serviceList)
    }

    const redirectUri = oauthRedirect(req)
    const sessionData = {
      provider,
      clientId: clientId as string,
      clientSecret: clientSecret as string,
      credentialName: credentialName as string || `${oauthProvider.displayName} - ${new Date().toLocaleDateString()}`,
      credentialType: credentialType as string,
      userId,
      workspaceId, credentialId, redirectUri,
      scopes,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
    }
    const redis = await getRedisClient()
    const ciphertext = encryptCredential(sessionData, credentialKey(process.env.CREDENTIAL_ENCRYPTION_KEY))
    await redis.set(sessionKey(state, userId, workspaceId), ciphertext, { EX: 600 })

    const authorizationUrl = oauthProvider.getAuthorizationUrl({
      clientId: clientId as string,
      redirectUri,
      state,
      scopes,
    })

    res.json({
      success: true,
      data: {
        authorizationUrl,
        callbackUrl: redirectUri, // Return the backend callback URL for user to add to OAuth app
      },
    })
  } catch (error) {
    next(error)
  }
})

/**
 * Backend endpoint to exchange OAuth code for tokens
 * Called by the frontend after receiving the code from OAuth provider
 */
router.post(["/oauth/:provider/callback", "/oauth/callback"], ...canManage, async (req: WorkspaceRequest, res, next) => {
  try {
    const { code, state } = req.body
    if (typeof state !== "string" || !/^[a-f0-9]{64}$/.test(state) || typeof code !== "string" || !code) {
      throw new AppError("Invalid or expired OAuth state", 400)
    }
    const key = sessionKey(state, req.user!.id, req.workspace!.workspaceId)
    const redis = await getRedisClient()
    const ciphertext = await redis.get(key)
    if (!ciphertext?.startsWith("v2:")) throw new AppError("Invalid or expired OAuth state", 400)
    const session = decryptCredential(ciphertext, credentialKey(process.env.CREDENTIAL_ENCRYPTION_KEY)) as unknown as OAuthSession
    const redirectUri = oauthRedirect(req)
    if (session.redirectUri !== redirectUri || session.expiresAt <= Date.now() ||
        session.userId !== req.user!.id || session.workspaceId !== req.workspace!.workspaceId ||
        (req.params.provider && req.params.provider !== session.provider)) {
      throw new AppError("Invalid or expired OAuth state", 400)
    }
    const provider = session.provider
    const oauthProvider = oauthProviderRegistry.get(provider)
    if (!oauthProvider) throw new AppError("Invalid provider", 400)
    // Only the first valid callback can redeem the provider code.
    if (await redis.getDel(key) !== ciphertext) throw new AppError("Invalid or expired OAuth state", 400)
    const tokens = await oauthProvider.exchangeCodeForTokens({
      code,
      clientId: session.clientId,
      clientSecret: session.clientSecret,
      redirectUri,
    })

    // Create credential
    const credentialData = {
      clientId: session.clientId,
      clientSecret: session.clientSecret,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: tokens.tokenType || "Bearer",
      expiresIn: tokens.expiresIn,
    }

    const credential = session.credentialId
      ? await getCredentialService().updateCredential(session.credentialId, session.userId, {data: credentialData}, session.workspaceId)
      : await getCredentialService().createCredential(
      session.userId,
      session.credentialName,
      session.credentialType,
      credentialData,
      undefined,
      { workspaceId: session.workspaceId }
    )


    
    logger.info(`OAuth credential created successfully`, {
      credentialId: credential.id,
      provider,
      credentialType: session.credentialType
    })

    // Return success response to frontend
    res.json({
      success: true,
      data: {
        credential: { id: credential.id, name: credential.name, type: credential.type, isOwner: true }
      }
    })
  } catch (error) {
    logger.error("OAuth callback error:", error)
    next(error)
  }
})

/**
 * Refresh OAuth token
 * POST /oauth/:provider/refresh
 */
router.post(["/oauth/:provider/refresh", "/:provider/refresh"], ...canManage, async (req: WorkspaceRequest, res, next) => {
  try {
    const { provider } = req.params
    const { credentialId } = req.body

    if (!credentialId) {
      throw new AppError("Credential ID is required", 400)
    }

    // Get OAuth provider
    const oauthProvider = oauthProviderRegistry.get(provider)
    if (!oauthProvider) {
      throw new AppError(`OAuth provider '${provider}' not found`, 400)
    }

    // Check if provider supports token refresh
    if (!oauthProvider.refreshAccessToken) {
      throw new AppError(`Provider '${provider}' does not support token refresh`, 400)
    }

    // Get credential
    const credentialService = global.credentialService
    if (!credentialService) {
      throw new AppError("Credential service not initialized", 500)
    }

    const credential = await credentialService.getCredential(credentialId, req.user!.id, {workspaceId: req.workspace!.workspaceId})
    if (!credential || credential.userId !== req.user!.id || credentialService.getCredentialType(credential.type)?.oauthProvider !== provider) {
      throw new AppError("Credential not found", 404)
    }

    const { clientId, clientSecret, refreshToken } = credential.data
    if (!clientId || !clientSecret || !refreshToken) {
      throw new AppError("Missing required credential data for token refresh", 400)
    }

    // Refresh the token
    const tokens = await oauthProvider.refreshAccessToken({
      refreshToken,
      clientId,
      clientSecret,
    })

    // Update credential with new tokens
    const updatedData = {
      ...credential.data,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || refreshToken, // Use new refresh token if provided
      expiresIn: tokens.expiresIn,
      tokenObtainedAt: new Date().toISOString(),
    }

    await credentialService.updateCredential(credentialId, req.user!.id, { data: updatedData }, req.workspace!.workspaceId)

    res.json({
      success: true,
      data: {
        message: "Token refreshed successfully",
        expiresIn: tokens.expiresIn,
      },
    })
  } catch (error) {
    next(error)
  }
})

/**
 * Get service-specific scopes
 */
function getScopesForService(provider: string, service: string): string[] {
  if (provider === "google") {
    const scopeMap: Record<string, string[]> = {
      gmail: [
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.send",
        "https://www.googleapis.com/auth/gmail.modify",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
      drive: [
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
      "google-drive": [ // Alias for drive
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
      sheets: [
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
      calendar: [
        "https://www.googleapis.com/auth/calendar",
        "https://www.googleapis.com/auth/calendar.events",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
      all: [
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.send",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/calendar",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
    }
    return scopeMap[service] || scopeMap.gmail
  }

  if (provider === "microsoft") {
    const scopeMap: Record<string, string[]> = {
      outlook: ["Mail.Read", "Mail.Send", "User.Read", "offline_access"],
      onedrive: ["Files.ReadWrite.All", "User.Read", "offline_access"],
      calendar: ["Calendars.ReadWrite", "User.Read", "offline_access"],
      all: ["Mail.ReadWrite", "Files.ReadWrite.All", "Calendars.ReadWrite", "User.Read", "offline_access"],
    }
    return scopeMap[service] || scopeMap.outlook
  }

  if (provider === "slack") {
    const scopeMap: Record<string, string[]> = {
      basic: ["chat:write", "channels:read", "users:read"],
      messaging: ["chat:write", "chat:write.public", "channels:read", "channels:history", "users:read"],
      admin: ["chat:write", "channels:read", "channels:manage", "users:read", "users:write", "team:read"],
      all: ["chat:write", "chat:write.public", "channels:read", "channels:history", "channels:manage", "users:read", "users:write", "team:read", "files:read", "files:write"],
    }
    return scopeMap[service] || scopeMap.basic
  }

  // Default scopes
  return oauthProviderRegistry.get(provider)?.scopes || []
}

/**
 * Get scopes for multiple services
 */
function getScopesForServices(provider: string, services: string[]): string[] {
  const allScopes = new Set<string>();
  
  for (const service of services) {
    const scopes = getScopesForService(provider, service);
    scopes.forEach(scope => allScopes.add(scope));
  }
  
  return Array.from(allScopes);
}

export default router
