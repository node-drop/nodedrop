import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CustomNodesPage } from '@/pages/CustomNodesPage'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ apiClient: api }))
vi.mock('@/stores/workspace', () => ({ useWorkspaceStore: () => 'workspace-test' }))

describe('CustomNodesPage', () => {
  beforeEach(() => { vi.resetAllMocks(); api.get.mockResolvedValue({ data: [] }) })

  it('renders the workspace page and installed nodes by default', async () => {
    render(<CustomNodesPage />)
    expect(screen.getByRole('heading', { name: 'Custom Nodes' })).toBeVisible()
    expect(screen.getByText('Manage, create, and discover custom nodes for your workflows')).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Installed Nodes' })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByText('No custom nodes installed')).toBeVisible()
  })

  it('exposes marketplace, creation and upload tabs', async () => {
    render(<CustomNodesPage />)
    for (const name of ['Marketplace', 'Create Node', 'Upload']) expect(screen.getByRole('tab', { name })).toBeVisible()
    await screen.findByText('No custom nodes installed')
  })

  it('displays a failed request and allows retry', async () => {
    api.get.mockRejectedValueOnce(Error('Connection lost'))
    render(<CustomNodesPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('No custom nodes installed')).toBeVisible()
  })

  it('shows loading while the list request is pending', () => {
    api.get.mockReturnValue(new Promise(() => {}))
    render(<CustomNodesPage />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading packages...')
  })

  it('keeps installation disabled when validation fails', async () => {
    api.post.mockRejectedValueOnce(Error('Invalid transform'))
    render(<CustomNodesPage />)
    await userEvent.click(screen.getByRole('tab', { name: 'Create Node' }))
    fireEvent.click(screen.getByRole('button', { name: 'Validate Package' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid transform')
    expect(screen.getByText('Install in workspace')).toBeDisabled()
  })
})
