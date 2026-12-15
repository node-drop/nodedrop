import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CustomNodesPage } from '@/pages/CustomNodesPage'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ apiClient: api }))
vi.mock('@/stores/workspace', () => ({ useWorkspaceStore: () => 'workspace-test' }))

describe('Custom node system', () => {
  beforeEach(() => { vi.resetAllMocks(); api.get.mockResolvedValue({ data: [] }) })

  it('validates, invalidates a changed draft and installs the checked version', async () => {
    render(<CustomNodesPage />)
    await screen.findByText('No custom nodes installed')
    await userEvent.click(screen.getByRole('tab', { name: 'Create Node' }))
    const validate = screen.getByRole('button', { name: 'Validate Package' })
    const install = screen.getByRole('button', { name: 'Install in workspace' })
    fireEvent.click(validate)
    await screen.findByRole('status')
    expect(api.post).toHaveBeenCalledWith('/custom-nodes/transforms/validate', expect.objectContaining({ version: '1.0.0' }))
    const field = screen.getByLabelText('Transform JSON') as HTMLTextAreaElement
    fireEvent.change(field, { target: { value: field.value.replace('1.0.0', '1.0.1') } })
    expect(install).toBeDisabled()
    fireEvent.click(validate)
    await screen.findByRole('status')
    api.get.mockResolvedValue({ data: [{ id: 'community-uppercase', name: 'Uppercase', nodeTypes: ['community-uppercase'], installedVersion: '1.0.1' }] })
    fireEvent.click(install)
    expect(await screen.findByText('v1.0.1')).toBeVisible()
    expect(api.post).toHaveBeenLastCalledWith('/custom-nodes/transforms', expect.objectContaining({ version: '1.0.1' }))
  })

  it('searches and installs the selected marketplace version', async () => {
    render(<CustomNodesPage />)
    await screen.findByText('No custom nodes installed')
    api.get.mockResolvedValue({ data: { packages: [{ id: 'community-example', name: 'Example', version: '1.1.0',
      versions: ['1.1.0', '1.0.0'], nodeTypes: ['community-example'] }] } })
    await userEvent.click(screen.getByRole('tab', { name: 'Marketplace' }))
    fireEvent.change(screen.getByLabelText('Search marketplace'), { target: { value: 'Example' } })
    fireEvent.change(await screen.findByLabelText('Example version'), { target: { value: '1.0.0' } })
    expect(api.get).toHaveBeenCalledWith('/custom-nodes/marketplace/search?limit=100&query=Example')
    fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    expect(await screen.findByText('Example 1.0.0 installed')).toBeVisible()
    expect(api.post).toHaveBeenCalledWith('/custom-nodes/marketplace/install', { packageId: 'community-example', version: '1.0.0' })
  })
})
