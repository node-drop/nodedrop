import { createHash, randomUUID } from 'node:crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { credentials } from '../db/schema/credentials'
import { credentialKey, decryptCredential, encryptCredential } from '../utils/credentialCipher'
import { AppError } from '../utils/errors'
import { membershipsFor } from '../services/execution/ExecutionAccess'
import { managedApp, nodeAccess, refreshApp, type AppGrant } from './appConnection'

const key = () => credentialKey(process.env.CREDENTIAL_ENCRYPTION_KEY)
const decode = (data: string) => decryptCredential(data, key()) as AppGrant

export async function saveApp(grant: AppGrant, session: { userId: string; workspaceId: string; credentialId?: string }) {
  const { userId, workspaceId, credentialId } = session
  const type = grant.provider
  const name = 'App:' + createHash('sha256').update(JSON.stringify([workspaceId, type, grant.subject])).digest('hex')
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`)
    const [existing] = await tx.select().from(credentials).where(and(eq(credentials.workspaceId, workspaceId),
      eq(credentials.name, name), eq(credentials.userId, userId))).for('update')
    if ((credentialId && existing?.id !== credentialId) || (existing && (!managedApp(existing.id) || existing.type !== type))) {
      throw new AppError('Choose the same account to reconnect.', 409)
    }
    const data = encryptCredential(grant, key())
    const id = existing?.id || 'aconn_' + randomUUID()
    if (existing) {
      const updated = await tx.update(credentials).set({ data, updatedAt: new Date() }).where(and(
        eq(credentials.id, id), inArray(credentials.workspaceId, membershipsFor(userId, true))))
      if (!updated.rowCount) throw new AppError('Workspace access changed.', 403)
    } else {
      await tx.insert(credentials).values({ id, name, type, workspaceId, userId, data })
    }
    return { id, type, name: grant.label, isOwner: true }
  })
}

// Airtable rotates refresh tokens. Lock and re-read on expiry so that concurrent workers
// never redeem the same refresh token twice and invalidate the connection.
export async function appAccess(row: { id: string; data: string }) {
  const current = decode(row.data)
  if (!current.expiresAt || current.expiresAt > Date.now() + 120000) return nodeAccess(current)
  return db.transaction(async tx => {
    const [latest] = await tx.select({ data: credentials.data }).from(credentials)
      .where(eq(credentials.id, row.id)).for('update')
    if (!latest) throw new AppError('Connection no longer exists.', 404)
    const previous = decode(latest.data)
    const next = await refreshApp(previous)
    if (next !== previous) {
      await tx.update(credentials).set({ data: encryptCredential(next, key()), updatedAt: new Date() })
        .where(eq(credentials.id, row.id))
    }
    return nodeAccess(next)
  })
}
