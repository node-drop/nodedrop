import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import { Layout } from '@/components/layout/Layout'
import { globalToastManager } from '@/hooks/useToast'
import { socketService } from '@/services/socket'
import { useAuthStore } from '@/stores'

vi.mock('@/components/app-sidebar', () => ({ AppSidebar: () => <nav aria-label="Workspace" /> }))

describe('Workspace layout', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.spyOn(socketService, 'initialize').mockImplementation(() => {})
    vi.spyOn(socketService, 'disconnect').mockImplementation(() => {})
    useAuthStore.setState({ isAuthenticated: false, token: null })
  })

  afterEach(() => {
    act(() => globalToastManager.hideAllToasts())
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function mount() {
    render(<MemoryRouter><Routes><Route element={<Layout />}>
      <Route index element={<h1>Workflows</h1>} />
    </Route></Routes></MemoryRouter>)
  }

  it('fills the viewport with a flexible main region and navigation', () => {
    mount()
    const main = screen.getByRole('main')
    expect(main.parentElement).toHaveClass('min-h-svh', 'flex')
    expect(main).toHaveClass('flex-1', 'flex-col')
    expect(screen.getByRole('navigation', { name: 'Workspace' })).toBeVisible()
  })

  it('renders the active route inside main', () => {
    mount()
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Workflows' })).toBeVisible()
  })

  it('connects after sign-in and disconnects on sign-out', () => {
    mount()
    expect(socketService.initialize).not.toHaveBeenCalled()
    act(() => useAuthStore.setState({ isAuthenticated: true, token: 'test-session' }))
    expect(socketService.initialize).toHaveBeenCalledWith('test-session')
    vi.mocked(socketService.disconnect).mockClear()
    act(() => useAuthStore.setState({ isAuthenticated: false, token: null }))
    expect(socketService.disconnect).toHaveBeenCalledOnce()
  })

  it.each(['showSuccess', 'showError'] as const)('renders %s notifications in the shared layout', method => {
    mount()
    act(() => { globalToastManager[method]('Save result') })
    expect(screen.getByText('Save result')).toBeVisible()
  })
})
