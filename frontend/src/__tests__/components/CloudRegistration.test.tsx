import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { RegisterPage } from '@/pages/RegisterPage'

const { signUp, open, cloud } = vi.hoisted(() => ({ signUp: vi.fn(), open: vi.fn(), cloud: vi.fn() }))
vi.mock('@/services', () => ({ apiClient: { get: async () => ({ data: { registrationEnabled: true } }) } }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ handleSignUp: signUp, isLoading: false }) }))
vi.mock('@/config/edition', () => ({ cloudRouting: cloud, openWorkspace: open }))

const input = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const renderPage = () => act(async () => { render(<MemoryRouter><RegisterPage /></MemoryRouter>) })
const response = (available: boolean) => ({ ok: true, json: async () => ({ available }) })

describe('Cloud workspace signup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cloud.mockReturnValue({ login: 'https://cloud.nodedrop.test' })
    vi.stubGlobal('fetch', vi.fn(async () => response(true)))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('checks a normalized address, handles a conflict, and opens the corrected workspace', async () => {
    await renderPage()
    input('First name', 'Alex')
    input('Last name', 'Example')
    input('Email address', 'alex@example.test')
    input('Password', 'Example123!')
    input('Confirm password', 'Example123!')
    const submit = screen.getByRole('button', { name: 'Create workspace' })
    input('Workspace address', 'bad.name')
    expect(submit).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()
    input('Workspace address', 'My-Team')
    await screen.findByText('This address is available.')
    expect(fetch).toHaveBeenCalledWith('/api/auth/workspace-availability?slug=my-team', expect.anything())
    signUp.mockRejectedValueOnce({ code: 'WORKSPACE_ADDRESS_TAKEN', message: 'Address just taken.' })
    fireEvent.click(submit)
    await screen.findByText('Address just taken.')
    expect(open).not.toHaveBeenCalled()
    input('Workspace address', 'my-team-2')
    await screen.findByText('This address is available.')
    fireEvent.click(submit)
    await waitFor(() => expect(open).toHaveBeenCalledWith('my-team-2'))
    expect(signUp).toHaveBeenLastCalledWith('alex@example.test', 'Example123!', 'Alex Example', 'my-team-2')
  })

  it('blocks reserved or taken names and ignores a late check for a previous name', async () => {
    let finish!: (value: ReturnType<typeof response>) => void
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(response(false)))
    await renderPage()
    input('Workspace address', 'earlier')
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    input('Workspace address', 'docs')
    await screen.findByText(/address is unavailable/)
    finish(response(true))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(screen.getByRole('button', { name: 'Create workspace' })).toBeDisabled()
  })

  it('leaves self-hosted registration alone', async () => {
    cloud.mockReturnValue(null)
    await renderPage()
    expect(screen.queryByLabelText('Workspace address')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})
