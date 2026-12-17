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
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const response = (data: object, ok = true) => ({ ok, headers: new Headers(), json: async () => data })

async function send() {
  await renderPage()
  input('Email address', 'Alex@example.test')
  click('Send verification code')
  await screen.findByLabelText('Verification code')
}

async function reachWorkspace() {
  await send()
  input('Verification code', '012345')
  click('Verify email')
  await screen.findByLabelText('Full name')
  input('Full name', 'Alex Example')
  input('Password', 'Example123!')
  click('Continue')
  await screen.findByLabelText('Workspace address')
}

describe('Cloud workspace signup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cloud.mockReturnValue({ login: 'https://cloud.nodedrop.test' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('send-code')) return response({ sent: true, retryAfter: 60 })
      if (url.endsWith('verify-code')) return response({ verified: true })
      return response({ available: true })
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('only collects email first and accepts a six digit code with a leading zero', async () => {
    await renderPage()
    expect(screen.queryAllByRole('textbox')).toHaveLength(1)
    expect(screen.queryByLabelText('Password')).toBeNull()
    input('Email address', 'Alex@example.test')
    click('Send verification code')
    const field = await screen.findByLabelText('Verification code')
    await waitFor(() => expect(field).toHaveFocus())
    expect(fetch).toHaveBeenCalledWith('/api/auth/registration/send-code', expect.objectContaining({
      body: JSON.stringify({ email: 'alex@example.test' }),
    }))
    expect(button(/Resend code/)).toBeDisabled()
    expect(screen.queryByLabelText('Full name')).toBeNull()
    input('Verification code', '0a12')
    expect(button('Verify email')).toBeDisabled()
    input('Verification code', '012 345')
    click('Verify email')
    await screen.findByLabelText('Full name')
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/registration/verify-code', expect.objectContaining({
      body: JSON.stringify({ email: 'alex@example.test', code: '012345' }),
    }))
    expect(screen.queryByLabelText('Workspace address')).toBeNull()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('stays on the code screen on failure and lets users correct an email address', async () => {
    await send()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Invalid or expired code.' }), {status: 400}))
    input('Verification code', '012345')
    click('Verify email')
    await screen.findByText('Invalid or expired code.')
    expect(screen.queryByLabelText('Full name')).toBeNull()
    click('Change email')
    expect(screen.getByLabelText('Email address')).toHaveValue('alex@example.test')
    expect(screen.queryByLabelText('Verification code')).toBeNull()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('directs a verified existing user to sign in', async () => {
    await send()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({existing: true})))
    input('Verification code', '012345')
    click('Verify email')
    await screen.findByText(/You already have an account/)
    expect(screen.getByRole('link', {name: 'Sign in'})).toHaveAttribute('href', '/login')
    expect(signUp).not.toHaveBeenCalled()
  })

  it('asks for verification again when the signup session has expired', async () => {
    await reachWorkspace()
    input('Workspace address', 'my-team')
    await screen.findByText('This address is available.')
    signUp.mockRejectedValueOnce({ code: 'VERIFY_EMAIL_FIRST', message: 'Verify again.' })
    click('Create workspace')
    await screen.findByText('Verify again.')
    expect(screen.getByLabelText('Email address')).toHaveValue('alex@example.test')
    expect(open).not.toHaveBeenCalled()
  })

  it('handles a conflict and opens the corrected address without repeating verification', async () => {
    await reachWorkspace()
    const submit = button('Create workspace')
    input('Workspace address', 'bad.name')
    expect(submit).toBeDisabled()
    expect(fetch).toHaveBeenCalledTimes(2)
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
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('blocks reserved or taken names and ignores a late check for a previous name', async () => {
    await reachWorkspace()
    let finish!: (value: ReturnType<typeof response>) => void
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(response({ available: false })))
    input('Workspace address', 'earlier')
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    input('Workspace address', 'docs')
    await screen.findByText(/address is unavailable/)
    finish(response({ available: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(button('Create workspace')).toBeDisabled()
  })

  it('leaves self-hosted registration alone', async () => {
    cloud.mockReturnValue(null)
    await renderPage()
    expect(screen.queryByLabelText('Workspace address')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})
