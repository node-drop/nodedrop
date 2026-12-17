import { createHash, randomUUID } from 'node:crypto'
import { and, eq, sql, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { credentials } from '../db/schema/credentials'
import { credentialKey, decryptCredential, encryptCredential } from '../utils/credentialCipher'
import { AppError } from '../utils/errors'
import { membershipsFor } from '../services/execution/ExecutionAccess'
import { GoogleOAuthProvider } from './providers/GoogleOAuthProvider'
import type { OAuthProvider } from './OAuthProviderRegistry'
import {
  type GoogleConnection, type GoogleService, managedGoogle, mergeGoogleGrant, refreshGoogleGrant, verifyGoogleGrant,
} from './googleConnection'

const key = () => credentialKey(process.env.CREDENTIAL_ENCRYPTION_KEY)
const decode = (cipher: string) => decryptCredential(cipher, key()) as GoogleConnection
const encode = (grant: GoogleConnection) => encryptCredential(grant, key())

export async function googleMetadata(id: string, userId: string, workspaceId: string) {
  if (!managedGoogle(id)) throw new AppError('Google account not found.', 404)
  const row = await db.query.credentials.findFirst({ where: and(eq(credentials.id, id),
    eq(credentials.workspaceId, workspaceId), eq(credentials.userId, userId), eq(credentials.type, 'googleOAuth2')) })
  if (!row) throw new AppError('Google account not found.', 404)
  const { email, services } = decode(row.data)
  return { email, services }
}

// Serialize concurrent callbacks for the same Google subject, including the first sign-in.
// A fresh ID after disconnect prevents workflows silently inheriting a new connection.
export async function saveGoogleConnection(provider: OAuthProvider,
  tokens: Awaited<ReturnType<OAuthProvider['exchangeCodeForTokens']>>,
  session: { userId: string; workspaceId: string; credentialId?: string; googleServices: GoogleService[] }) {
  const { userId, workspaceId, credentialId, googleServices: services } = session
  const identity = await verifyGoogleGrant(provider, tokens, services)
  const name = 'Google:' + createHash('sha256').update(JSON.stringify([workspaceId, identity.subject])).digest('hex')
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`)
    const existing = await tx.query.credentials.findFirst({
      where: and(eq(credentials.workspaceId, workspaceId), eq(credentials.name, name)),
    })
    if (credentialId && existing?.id !== credentialId) throw new AppError('Choose the Google account you are updating.', 409)
    if (existing && (!managedGoogle(existing.id) || existing.userId !== userId)) {
      throw new AppError('This Google account is already connected in this workspace.', 409)
    }
    const grant = mergeGoogleGrant(identity, services, tokens, existing && decode(existing.data))
    const data = encode(grant)
    const type = 'googleOAuth2'
    const id = existing?.id || 'gconn_' + randomUUID()
    if (existing) {
      const updated = await tx.update(credentials).set({ data, updatedAt: new Date() }).where(and(
        eq(credentials.id, id), eq(credentials.userId, userId), eq(credentials.workspaceId, workspaceId),
        inArray(credentials.workspaceId, membershipsFor(userId, true)), eq(credentials.data, existing.data)))
      if (!updated.rowCount) throw new AppError('Google connection changed. Please try again.', 409)
    } else {
      await tx.insert(credentials).values({ id, name, type, workspaceId, userId, data })
    }
    return { id, name: identity.email, type }
  })
}


// Called only after CredentialService has checked workspace membership and access.
// Never pass the refresh token or the app secret on to node code.
export async function googleAccess(row: { id: string; data: string }) {
  const current = decode(row.data)
  const next = await refreshGoogleGrant(current, GoogleOAuthProvider)
  if (next !== current) {
    await db.update(credentials).set({ data: encode(next), updatedAt: new Date() })
      .where(and(eq(credentials.id, row.id), eq(credentials.data, row.data)))
  }
  return { accessToken: next.accessToken, googleServices: next.services }
}
