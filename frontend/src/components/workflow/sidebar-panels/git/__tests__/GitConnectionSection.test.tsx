import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { GitConnectionSection } from '../GitConnectionSection'

const api = vi.hoisted(() => ({
  connectRepository: vi.fn(), disconnectRepository: vi.fn(), list: vi.fn(),
  isConnecting: false, connectionError: null as string | null,
}))
vi.mock('@/stores/git', () => ({ useGitStore: () => api }))
vi.mock('@/services/git.service', () => ({
  GitService: class { getGitCredentials = api.list },
}))

const saved = { id: 'key-1', name: 'Test source', type: 'github' }
const expired = { ...saved, id: 'old', expiresAt: '2020-01-01T00:00:00Z' }
const url = 'https://github.com/user/repo.git'
const info = { workflowId: 'flow', repositoryUrl: url, branch: 'main', connected: true,
  lastSyncAt: new Date('2024-01-01T12:00:00Z'), lastCommitHash: 'abc123', unpushedCommits: 2 }

async function open(connected = false, readOnly = false) {
  render(<MemoryRouter><GitConnectionSection workflowId="flow"
    connected={connected} repositoryInfo={connected ? info : undefined} readOnly={readOnly} /></MemoryRouter>)
  await waitFor(() => expect(api.list).toHaveBeenCalled())
}
const submit = () => screen.getByRole('button', { name: 'Connect Repository' })
const repository = () => screen.getByLabelText(/Repository URL/)
const fill = (value: string) => fireEvent.change(repository(), { target: { value } })

describe('Git connection using saved credentials', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.list.mockResolvedValue([saved])
    api.isConnecting = false
    api.connectionError = null
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('uses a saved credential and never requests a raw token', async () => {
    await open()
    expect(repository()).toBeVisible()
    expect(screen.queryByLabelText(/access token/i)).not.toBeInTheDocument()
    expect(submit()).toBeEnabled()
  })
  it('requires a URL', async () => {
    await open()
    fireEvent.click(submit())
    expect(screen.getByText('Repository URL is required')).toBeVisible()
    expect(api.connectRepository).not.toHaveBeenCalled()
  })
  for (const bad of ['invalid', 'https://user:example@example.com/repo.git', 'file:///local']) {
    it('rejects invalid or embedded credentials in ' + bad, async () => {
      await open()
      fill(bad)
      fireEvent.click(submit())
      expect(screen.getByText('Invalid repository URL format')).toBeVisible()
      expect(api.connectRepository).not.toHaveBeenCalled()
    })
  }
  it('selects a usable credential, trims the URL and sends only the credential ID', async () => {
    api.list.mockResolvedValue([expired, saved])
    await open()
    fill(' ' + url + ' ')
    fireEvent.click(submit())
    expect(api.connectRepository).toHaveBeenCalledWith('flow', {
      repositoryUrl: url, branch: 'main', credentialId: saved.id,
    })
  })
  it('blocks expired credentials', async () => {
    api.list.mockResolvedValue([expired])
    await open()
    expect(submit()).toBeDisabled()
  })
  it('provides a path to set up a missing credential', async () => {
    api.list.mockResolvedValue([])
    await open()
    expect(await screen.findByText('Create Git Credential')).toBeVisible()
    expect(submit()).toBeDisabled()
  })
  it('displays the connection error', async () => {
    api.connectionError = 'Connection refused'
    await open()
    expect(screen.getByText('Connection refused')).toBeVisible()
  })
  it('blocks parallel submissions while connecting', async () => {
    api.isConnecting = true
    await open()
    expect(repository()).toBeDisabled()
    expect(screen.getByRole('button', { name: /Connecting/ })).toBeDisabled()
  })
  it('prevents read-only connections', async () => {
    await open(false, true)
    expect(repository()).toBeDisabled()
    expect(submit()).toBeDisabled()
  })
  it('renders the connected branch, last sync and outstanding changes', async () => {
    await open(true)
    for (const label of ['Connected Repository', 'Successfully connected to repository', url, 'main', '2 commits', 'Last Sync']) {
      expect(screen.getByText(label)).toBeVisible()
    }
  })
  it('does not expose disconnect or edit to readers', async () => {
    await open(true, true)
    expect(screen.queryByRole('button', { name: /Disconnect|Edit Credentials/ })).not.toBeInTheDocument()
  })
  for (const approved of [true, false]) {
    it('honors disconnect confirmation ' + approved, async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(approved)
      await open(true)
      fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
      expect(confirm).toHaveBeenCalledTimes(1)
      if (approved) expect(api.disconnectRepository).toHaveBeenCalledWith('flow')
      else expect(api.disconnectRepository).not.toHaveBeenCalled()
    })
  }
})
