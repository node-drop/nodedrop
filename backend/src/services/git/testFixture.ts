import { afterAll, mock } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

// These tests run with Bun's per-file isolation. No application DB or remote is used.
const root = mkdtempSync(join(tmpdir(), 'nd-git-'))
afterAll(() => rmSync(root, { force: true, recursive: true }))
export const scope = { workspaceId: 'ws', userRole: 'MEMBER' } as const
export const getCredential = mock(async () => ({
  type: 'githubPAT', userId: 'test-user-456', workspaceId: scope.workspaceId, data: { token: 'test-token-123' }
}))
export const getCredentials = mock(async () => [] as unknown[])

const records = new Map<string, Record<string, unknown>>()
const dialect = new PgDialect()
const params = (where: SQL) => dialect.sqlToQuery(where).params
const lookup = (where: SQL) => {
  const [id, user] = params(where)
  const record = records.get(String(id))
  return user && record?.userId !== user ? undefined : record
}
export const fakeDb = {
  query: {
    workflows: {
      findFirst: mock(async ({ where }: { where: SQL }) => {
        const [id, user, workspace] = params(where)
        return user === 'test-user-456' && workspace === scope.workspaceId ? { id } : undefined
      })
    },
    workflowGitConfigs: { findFirst: async ({ where }: { where: SQL }) => lookup(where) },
  },
  insert: () => ({ values: (value: { workflowId: string }) => ({
    returning: async () => {
      const row = { ...value, id: value.workflowId }
      records.set(value.workflowId, row)
      return [row]
    }
  }) }),
  update: () => ({ set: (patch: Record<string, unknown>) => ({
    where: (where: SQL) => {
      const row = lookup(where)
      if (row) Object.assign(row, patch)
      return { returning: async () => row ? [row] : [] }
    }
  }) }),
  delete: () => ({ where: async (where: SQL) => {
    const row = lookup(where)
    if (row) records.delete(String(row.workflowId))
  } })
}

mock.module('../../config/git', () => ({
  gitConfig: { storage: { baseDir: root, tempDir: join(root, 'temp') } },
  getWorkflowRepoPath: (workflow: string) => join(root, workflow),
}))
mock.module('../../db/client', () => ({ db: fakeDb }))
mock.module('../CredentialService.factory', () => ({ getCredentialService: () => ({ getCredential, getCredentials }) }))
