import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { GitChangesList } from '../GitChangesList'
import { gitService, type GitChange } from '@/services/git.service'
import { useGitStore } from '@/stores/git'
import { useWorkflowStore } from '@/stores/workflow'

const changes: GitChange[] = [
  { path: 'workflow.json', type: 'modified', staged: false },
  { path: 'nodes.json', type: 'added', staged: true },
  { path: 'README.md', type: 'deleted', staged: false }
]
const mount = (files = changes) => render(<GitChangesList workflowId="wf" changes={files} />)
const choose = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('Git changed files', () => {
  beforeEach(() => {
    useGitStore.setState({ activeEnvironment: null })
    vi.spyOn(gitService, 'getDiff').mockResolvedValue({ oldContent: '{"name":"Previous"}', newContent: '{"name":"Current"}' })
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('shows an empty state without file buttons', () => {
    mount([])
    expect(screen.getByText('No changes')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each(changes)('lists $path and its status', change => {
    mount()
    const row = screen.getByRole('button', { name: new RegExp(change.path) })
    expect(row).toHaveTextContent(new RegExp(change.type, 'i'))
    expect(Boolean(within(row).queryByText('Staged'))).toBe(change.staged)
  })

  it('requests the chosen path and displays both versions', async () => {
    mount()
    choose(/nodes.json/)
    expect(gitService.getDiff).toHaveBeenCalledWith('wf', 'nodes.json', useWorkflowStore.getState().workflow, undefined)
    const dialog = await screen.findByRole('dialog', { name: /nodes.json/ })
    expect(await within(dialog).findByText(/"Previous"/)).toBeVisible()
    expect(within(dialog).getByText(/"Current"/)).toBeVisible()
  })

  it.each(['DEVELOPMENT', 'STAGING', 'PRODUCTION'] as const)('uses the %s environment for the diff', async activeEnvironment => {
    useGitStore.setState({ activeEnvironment })
    mount()
    choose(/workflow.json/)
    await screen.findByText(/"Current"/)
    expect(gitService.getDiff).toHaveBeenCalledWith('wf', 'workflow.json', useWorkflowStore.getState().workflow, activeEnvironment.toLowerCase())
  })

  it('displays plain text and does not invent a current version for deleted files', async () => {
    vi.mocked(gitService.getDiff).mockResolvedValueOnce({ oldContent: '# Notes', newContent: null })
    mount()
    choose(/README/)
    expect(await screen.findByText('# Notes')).toBeVisible()
    expect(screen.queryByText(/Current Version/)).toBeNull()
  })

  it('offers retry for the same file after a diff error', async () => {
    vi.mocked(gitService.getDiff).mockRejectedValueOnce(new Error('Offline'))
    mount()
    choose(/nodes.json/)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load/)
    choose(/Retry/)
    await screen.findByText(/"Current"/)
    expect(gitService.getDiff).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
