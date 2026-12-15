import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CustomNodeList } from '@/components/customNode/CustomNodeList'

const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn() }))
vi.mock('@/services/api', () => ({ apiClient: api }))
const pkg = { id: 'example', name: 'Example', installedVersion: '1.2.3', nodeTypes: ['first', 'second'] }

describe('CustomNodeList', () => {
  beforeEach(() => { vi.resetAllMocks() })
  afterEach(() => { vi.restoreAllMocks() })

  it('distinguishes an empty workspace from loading', async () => {
    api.get.mockResolvedValue({ data: [] })
    render(<CustomNodeList />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading packages')
    expect(await screen.findByText('No custom nodes installed')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/custom-nodes/packages')
  })

  it('lists every node and version and protects server-managed packages', async () => {
    api.get.mockResolvedValue({ data: [{ ...pkg, managed: true }] })
    render(<CustomNodeList />)
    expect(await screen.findByText('Example')).toBeInTheDocument()
    expect(screen.getByText('v1.2.3')).toBeInTheDocument()
    expect(screen.getByText('first, second')).toBeInTheDocument()
    expect(screen.queryByText('Uninstall')).not.toBeInTheDocument()
  })

  it('confirms package uninstall and refreshes the installed list', async () => {
    api.get.mockResolvedValueOnce({ data: [pkg] }).mockResolvedValue({ data: [] })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    render(<CustomNodeList />)
    const button = await screen.findByRole('button', { name: 'Uninstall' })
    fireEvent.click(button)
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('first, second'))
    expect(api.delete).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/custom-nodes/packages/first'))
    expect(await screen.findByText('No custom nodes installed')).toBeInTheDocument()
  })
})
