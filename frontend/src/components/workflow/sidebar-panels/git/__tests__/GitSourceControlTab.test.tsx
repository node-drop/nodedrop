import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GitSourceControlTab } from '../GitSourceControlTab'
import { useGitStore } from '@/stores/git'
import { useEnvironmentStore } from '@/stores/environment'
import { useWorkflowStore } from '@/stores/workflow'
import { toast } from 'sonner'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const status = {
  workflowId: 'wf', branch: 'main', modified: true, staged: false, unpushedCommits: 2, ahead: 2, behind: 0,
  changes: [
    { path: 'workflow.json', type: 'modified' as const, staged: false },
    { path: 'nodes.json', type: 'added' as const, staged: true }
  ]
}
const mount = (readOnly = false) => render(<GitSourceControlTab workflowId="wf" readOnly={readOnly} />)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const item = (name: string) => screen.getByRole('menuitem', { name })
async function menu() {
  fireEvent.keyDown(button('More actions'), { key: 'ArrowDown' })
  await screen.findByRole('menu')
}

describe('Git source control tab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useEnvironmentStore.setState({ selectedEnvironment: null })
    useGitStore.setState({ ...useGitStore.getInitialState(), status,
      refreshStatus: vi.fn().mockResolvedValue(undefined), push: vi.fn(), pull: vi.fn(), sync: vi.fn() })
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('lists every changed file with the staged count', () => {
    mount()
    expect(screen.getByRole('heading', { name: '2 changes (1 staged)' })).toBeVisible()
    expect(button(/workflow.json/)).toBeVisible()
    expect(button(/nodes.json/)).toHaveTextContent('Staged')
  })

  it('shows pending push count', () => {
    mount()
    expect(screen.getByText('2 unpushed commits')).toBeVisible()
    expect(button('Push 2 commits')).toBeEnabled()
  })

  it('does not claim to be up to date with outgoing commits', () => {
    useGitStore.setState({ status: { ...status, changes: [] } })
    mount()
    expect(screen.queryByText('Up to date')).toBeNull()
    expect(button('Push 2 commits')).toBeEnabled()
  })

  it('shows incoming commits when there are no outgoing commits', () => {
    useGitStore.setState({ status: { ...status, changes: [], unpushedCommits: 0, ahead: 0, behind: 1 } })
    mount()
    expect(screen.getByText('1 incoming commit')).toBeVisible()
    expect(screen.queryByText('Up to date')).toBeNull()
  })

  it('shows up to date only for a clean workflow', () => {
    useGitStore.setState({ status: { ...status, changes: [], unpushedCommits: 0, ahead: 0 } })
    mount()
    expect(screen.getByText('Up to date')).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('exposes an editable commit message with local changes', () => {
    mount()
    expect(screen.getByPlaceholderText('Describe your changes...')).toBeEnabled()
  })

  it('pushes from the primary action', () => {
    mount()
    fireEvent.click(button('Push 2 commits'))
    expect(useGitStore.getState().push).toHaveBeenCalledWith('wf')
  })

  it.each(['Push', 'Pull', 'Sync'] as const)('runs the %s menu command', async name => {
    mount()
    await menu()
    fireEvent.click(item(name))
    const { push, pull, sync } = useGitStore.getState()
    if (name === 'Pull') expect(pull).toHaveBeenCalledWith('wf', undefined)
    else expect(name === 'Push' ? push : sync).toHaveBeenCalledWith('wf')
  })

  it('targets the selected environment on pull', async () => {
    useEnvironmentStore.setState({ selectedEnvironment: 'STAGING' })
    mount()
    await menu()
    fireEvent.click(item('Pull'))
    expect(useGitStore.getState().pull).toHaveBeenCalledWith('wf', { environment: 'staging' })
  })

  it('clears a stale environment after switching to the main workflow', () => {
    useGitStore.setState({ activeEnvironment: 'STAGING' })
    mount()
    expect(useGitStore.getState().activeEnvironment).toBeNull()
  })

  it('disables push in the menu without outgoing commits', async () => {
    useGitStore.setState({ status: { ...status, unpushedCommits: 0 } })
    mount()
    await menu()
    expect(item('Push')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(item('Push'))
    expect(useGitStore.getState().push).not.toHaveBeenCalled()
  })

  it.each(['isPushing', 'isPulling', 'isCommitting'])('locks conflicting operations when %s', operation => {
    useGitStore.setState({ [operation]: true })
    mount()
    expect(button('More actions')).toBeDisabled()
    expect(button('Refresh status')).toBeDisabled()
    expect(button(/^Push/)).toBeDisabled()
  })

  it('reports an operation failure', () => {
    useGitStore.setState({ operationError: 'Remote unavailable' })
    mount()
    expect(screen.getByText('Remote unavailable')).toBeVisible()
  })

  it('refreshes with the current workflow on mount and on request', async () => {
    mount()
    const { refreshStatus } = useGitStore.getState()
    expect(refreshStatus).toHaveBeenCalledWith('wf', useWorkflowStore.getState().workflow, undefined)
    fireEvent.click(button('Refresh status'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Git status/), expect.anything()))
    expect(refreshStatus).toHaveBeenCalledTimes(2)
  })

  it('prevents edits and remote operations in read-only mode', () => {
    mount(true)
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
    expect(button('Push 2 commits')).toBeDisabled()
    expect(screen.getByPlaceholderText('Describe your changes...')).toBeDisabled()
    expect(button('Refresh status')).toBeEnabled()
  })

  it.each([true, false])('distinguishes loading from empty status when loading=%s', isLoadingStatus => {
    useGitStore.setState({ status: null, isLoadingStatus })
    mount()
    expect(screen.getByText(isLoadingStatus ? 'Loading status...' : 'No Git status available')).toBeVisible()
  })

  it('announces push success', () => {
    mount()
    act(() => useGitStore.setState({ lastPushResult: { success: true, pushed: 2 } }))
    expect(toast.success).toHaveBeenCalledWith('Pushed 2 commits to remote', expect.anything())
  })

  it('announces push failure', () => {
    mount()
    act(() => useGitStore.setState({ lastPushResult: { success: false, pushed: 0, error: 'Rejected' } }))
    expect(toast.error).toHaveBeenCalledWith('Rejected', expect.anything())
  })

  it('warns about merge conflicts instead of announcing a clean pull', () => {
    mount()
    act(() => useGitStore.setState({ lastPullResult: { success: true, conflicts: true, commits: [], conflictFiles: ['workflow.json'] } }))
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/1 file.*conflicts/), expect.anything())
    expect(toast.success).not.toHaveBeenCalled()
  })
})
