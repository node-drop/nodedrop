import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { GoogleConnection } from '@/components/credential/GoogleConnection'
import type { Credential } from '@/types'

const { get, post, refresh } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), refresh: vi.fn() }))
vi.mock('@/services/api', () => ({ apiClient: { get, post } }))
vi.mock('@/stores', () => ({ useCredentialStore: { getState: () => ({ fetchCredentials: refresh }) } }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('shows the callback when credentials are missing without asking for secrets', async () => {
  get.mockResolvedValue({ data: { enabled: false, callbackUrl: 'http://localhost:5678/oauth/callback' } })
  render(<GoogleConnection onConnected={vi.fn()} />)
  expect(await screen.findByText('http://localhost:5678/oauth/callback')).toBeInTheDocument()
  expect(screen.getAllByRole('checkbox')).toHaveLength(6)
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDisabled()
  expect(screen.queryByText(/client secret/i)).toBeNull()
})

test('reuses one account and completes the callback after the popup loses its opener', async () => {
  get.mockResolvedValue({ data: { enabled: true } })
  post.mockResolvedValue({ data: { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc' } })
  refresh.mockResolvedValue(undefined)
  const replace = vi.fn()
  vi.spyOn(window, 'open').mockReturnValue({ location: { replace }, closed: true } as unknown as Window)
  let send: (msg: unknown) => void = () => {}
  vi.stubGlobal('BroadcastChannel', class {
    constructor(public name: string) { expect(name).toBe('nodedrop-oauth-abc') }
    set onmessage(handler: (event: unknown) => void) {
      send = data => handler({ data, currentTarget: this })
    }
    close() {}
  })
  const credential = { id: 'existing', googleAccount: { email: 'owner@example.test', services: ['analytics'] } } as unknown as Credential
  const onConnected = vi.fn()
  render(<GoogleConnection credential={credential} service="searchConsole" onConnected={onConnected} />)
  expect(screen.queryByText('Gmail')).toBeNull()
  const button = screen.getByRole('button', { name: 'Allow additional access' })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
  await waitFor(() => expect(replace).toHaveBeenCalledOnce())
  expect(post).toHaveBeenCalledWith('/oauth/google/connect', {
    credentialId: 'existing', services: ['analytics', 'searchConsole'],
  })
  send({ type: 'oauth-success', credential: { id: 'existing' } })
  await waitFor(() => expect(onConnected).toHaveBeenCalledWith('existing'))
  expect(refresh).toHaveBeenCalledOnce()
})
