import { describe, expect, it, vi } from 'vitest'
import { backupService } from '../backup.service'

vi.mock('../api', () => ({ apiClient: {} }))

const backup = { version: '1.0.0', userId: 'owner', exportedAt: '2026-12-15', workflows: [], credentials: [], environments: [], variables: [] }
const read = (content: string) => backupService.readBackupFile(new File([content], 'backup.json', { type: 'application/json' }))

describe('backup preview', () => {
  it('accepts a portable file with empty record groups', async () => {
    await expect(read(JSON.stringify(backup))).resolves.toEqual(backup)
  })

  it('rejects malformed JSON before showing a preview', async () => {
    await expect(read('{')).rejects.toThrow('Invalid backup file format')
  })

  it.each([{ version: '2' }, { credentials: null }, { workflows: {} }, { environments: 1 }, { variables: undefined }])(
    'rejects unsupported version or malformed record groups %j',
    async patch => {
      await expect(read(JSON.stringify({ ...backup, ...patch }))).rejects.toThrow('Unsupported backup version')
    }
  )
})
